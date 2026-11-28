const v = require("./validate");

const PAYMENT_MODES = ["Cash", "UPI", "Card", "Cheque", "Bank transfer"];

function round2(n) {
  return Math.round(n * 100) / 100;
}

function itemFields(raw) {
  return {
    service_id: v.id(raw.service_id, "Service"),
    description: v.text(raw.description, "Charge name", { required: true, max: 120 }),
    qty: v.decimal(raw.qty ?? 1, "Quantity", { min: 0.01, max: 1000, required: true }),
    rate: v.decimal(raw.rate, "Rate", { min: 0, max: 10000000, required: true })
  };
}

function itemsFrom(list) {
  if (list === undefined || list === null) return [];
  if (!Array.isArray(list) || list.length > 40) v.fail("Charges must be a list of up to 40 lines.");
  return list.map(itemFields);
}

function itemsTotal(items) {
  return round2(items.reduce((sum, item) => sum + round2(item.qty * item.rate), 0));
}

function paymentFields(raw = {}) {
  return {
    mode: v.oneOf(raw.mode, "Payment mode", PAYMENT_MODES, { required: true, fallback: "Cash" }),
    reference: v.text(raw.reference, "Payment reference", { max: 80 })
  };
}

async function insertItems(runner, link, items, user) {
  const rows = [];
  for (const item of items) {
    rows.push(await runner.one(
      `insert into bill_items (op_visit_id, admission_id, service_id, description, qty, rate, created_by)
       values ($1, $2, $3, $4, $5, $6, $7) returning *`,
      [link.op_visit_id || null, link.admission_id || null, item.service_id, item.description, item.qty, item.rate, user.id]
    ));
  }
  return rows;
}

async function insertPayment(runner, payment, user) {
  return runner.one(
    `insert into payments (patient_id, op_visit_id, admission_id, kind, amount, mode, reference, created_by)
     values ($1, $2, $3, $4, $5, $6, $7, $8) returning *`,
    [payment.patient_id, payment.op_visit_id || null, payment.admission_id || null, payment.kind, payment.amount, payment.mode, payment.reference, user.id]
  );
}

function bedDays(admittedAt, until) {
  const ms = new Date(until).getTime() - new Date(admittedAt).getTime();
  return Math.max(1, Math.ceil(ms / 86400000));
}

async function admissionBill(runner, id, { at } = {}) {
  const admission = await runner.one(
    `select a.*, b.ward, b.bed_no, d.name as doctor_name, d.qualification as doctor_qualification, dep.name as department_name
     from admissions a join beds b on b.id = a.bed_id join doctors d on d.id = a.doctor_id
     left join departments dep on dep.id = a.department_id
     where a.id = $1`,
    [id]
  );
  if (!admission) return null;
  const [items, payments] = await Promise.all([
    runner.query("select * from bill_items where admission_id = $1 order by charged_on, id", [id]),
    runner.query("select * from payments where admission_id = $1 order by received_at, id", [id])
  ]);
  const until = admission.discharged_at || at || new Date().toISOString();
  const days = bedDays(admission.admitted_at, until);
  const bedCharge = admission.status === "cancelled" ? 0 : round2(days * admission.bed_rate);
  const charges = itemsTotal(items);
  const live = payments.filter((p) => !p.cancelled_at);
  const paid = round2(live.filter((p) => p.kind !== "refund").reduce((s, p) => s + p.amount, 0));
  const refunded = round2(live.filter((p) => p.kind === "refund").reduce((s, p) => s + p.amount, 0));
  const total = round2(bedCharge + charges);
  const net = round2(total - admission.discount);
  return {
    admission,
    items,
    payments,
    bill: { days, bed_charge: bedCharge, charges, total, discount: admission.discount, net, paid, refunded, balance: round2(net - paid + refunded) }
  };
}

module.exports = { PAYMENT_MODES, round2, itemsFrom, itemsTotal, paymentFields, insertItems, insertPayment, admissionBill, bedDays };
