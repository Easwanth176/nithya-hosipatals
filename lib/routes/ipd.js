const db = require("../db");
const v = require("../validate");
const { HttpError } = require("../http");
const { audit, notFound, format } = require("../common");
const { patientFields, insertPatient, searchClause } = require("../patient");
const { itemsFrom, paymentFields, insertItems, insertPayment, admissionBill, round2 } = require("../billing");

const SUMMARY_FIELDS = {
  diagnosis: ["Diagnosis", 2000],
  procedures: ["Procedures", 2000],
  treatment: ["Treatment given", 4000],
  condition_on_discharge: ["Condition on discharge", 1000],
  medications: ["Medicines on discharge", 4000],
  advice: ["Advice", 2000]
};

async function detail(runner, id, options) {
  const data = await admissionBill(runner, id, options);
  if (!data) throw notFound("Admission");
  data.patient = await runner.one("select * from patients where id = $1", [data.admission.patient_id]);
  return data;
}

async function lockAdmitted(t, id) {
  const admission = await t.one("select * from admissions where id = $1 for update", [id]);
  if (!admission) throw notFound("Admission");
  if (admission.status !== "admitted") throw new HttpError(409, "This admission is closed. Charges and payments can no longer change.");
  return admission;
}

module.exports = [
  {
    method: "GET",
    path: "/beds",
    access: "staff",
    async handler() {
      const beds = await db.query(
        `select b.*, a.id as admission_id, a.ip_no, a.admitted_at, p.id as patient_id, p.patient_no, p.title, p.first_name, p.surname
         from beds b
         left join admissions a on a.bed_id = b.id and a.status = 'admitted'
         left join patients p on p.id = a.patient_id
         order by b.ward, b.bed_no`
      );
      return { beds };
    }
  },
  {
    method: "GET",
    path: "/admissions",
    access: "staff",
    async handler(ctx) {
      const status = v.oneOf(ctx.query.get("status"), "Status", ["admitted", "discharged", "cancelled", "all"], { fallback: "admitted" });
      const q = v.text(ctx.query.get("q"), "Search", { max: 80 });
      const params = [];
      const where = [];
      if (status !== "all") {
        params.push(status);
        where.push(`a.status = $${params.length}`);
      }
      if (q) {
        const ip = q.match(/^ip\s*\/?\s*0*(\d{1,9})$/i);
        if (ip) {
          params.push(Number(ip[1]));
          where.push(`a.ip_no = $${params.length}`);
        } else {
          where.push(searchClause(q, params));
        }
      }
      const rows = await db.query(
        `select a.id, a.ip_no, a.admitted_at, a.discharged_at, a.status, a.reason, a.bed_rate,
                p.id as patient_id, p.patient_no, p.title, p.first_name, p.surname, p.mobile, p.age_years, p.gender,
                d.name as doctor_name, b.ward, b.bed_no
         from admissions a join patients p on p.id = a.patient_id join doctors d on d.id = a.doctor_id join beds b on b.id = a.bed_id
         ${where.length ? `where ${where.join(" and ")}` : ""}
         order by a.admitted_at desc limit 200`,
        params
      );
      return { admissions: rows };
    }
  },
  {
    method: "POST",
    path: "/admissions",
    access: "staff",
    async handler(ctx) {
      const body = await ctx.json();
      const patientId = v.id(body.patient_id, "Patient");
      const patientInput = !patientId && body.patient ? patientFields(body.patient) : null;
      if (!patientId && !patientInput) v.fail("Pick the patient to admit.");
      const doctorId = v.id(body.doctor_id, "Doctor", { required: true });
      const departmentId = v.id(body.department_id, "Department");
      const bedId = v.id(body.bed_id, "Bed", { required: true });
      const admittedAt = v.timestamp(body.admitted_at, "Admission time") || new Date().toISOString();
      if (new Date(admittedAt) > new Date(Date.now() + 5 * 60000)) v.fail("Admission time cannot be in the future.");
      const fields = {
        reason: v.text(body.reason, "Reason for admission", { required: true, max: 1000 }),
        attendant_name: v.text(body.attendant_name, "Attendant name", { max: 100 }),
        attendant_relation: v.text(body.attendant_relation, "Attendant relation", { max: 40 }),
        attendant_mobile: v.mobile(body.attendant_mobile, "Attendant mobile")
      };
      const advance = v.decimal(body.advance, "Advance", { min: 0, max: 10000000 }) || 0;
      const payment = advance > 0 ? paymentFields(body.payment) : null;

      const created = await db.tx(async (t) => {
        const patient = patientId
          ? await t.one("select * from patients where id = $1", [patientId])
          : await insertPatient(t, patientInput, ctx.user);
        if (!patient) throw notFound("Patient");
        const already = await t.one("select ip_no from admissions where patient_id = $1 and status = 'admitted'", [patient.id]);
        if (already) throw new HttpError(409, `This patient is already admitted (${format.ip(already.ip_no)}).`);
        const doctor = await t.one("select * from doctors where id = $1 and active", [doctorId]);
        if (!doctor) v.fail("Choose an active doctor.");
        const bed = await t.one("select * from beds where id = $1 and active for update", [bedId]);
        if (!bed) v.fail("Choose an active bed.");
        const busy = await t.one("select 1 from admissions where bed_id = $1 and status = 'admitted'", [bedId]);
        if (busy) throw new HttpError(409, `Bed ${bed.ward} ${bed.bed_no} is occupied. Choose another bed.`);
        const admission = await t.one(
          `insert into admissions (patient_id, admitted_at, department_id, doctor_id, bed_id, bed_rate, reason,
             attendant_name, attendant_relation, attendant_mobile, created_by, updated_by)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $11) returning *`,
          [patient.id, admittedAt, departmentId || doctor.department_id, doctor.id, bed.id, bed.daily_rate, fields.reason,
            fields.attendant_name, fields.attendant_relation, fields.attendant_mobile, ctx.user.id]
        );
        let receipt = null;
        if (advance > 0) {
          receipt = await insertPayment(t, { patient_id: patient.id, admission_id: admission.id, kind: "advance", amount: advance, ...payment }, ctx.user);
        }
        await audit(t, ctx.user, "create", "admission", admission.id,
          `${format.ip(admission.ip_no)} for ${format.patient(patient.patient_no)} in ${bed.ward} ${bed.bed_no}${advance ? `, advance ${advance}` : ""}`);
        return { admission_id: admission.id, patient_id: patient.id, payment_id: receipt ? receipt.id : null };
      });
      return created;
    }
  },
  {
    method: "GET",
    path: "/admissions/:id",
    access: "staff",
    async handler(ctx) {
      return detail(db, v.id(ctx.params.id, "Admission"));
    }
  },
  {
    method: "PUT",
    path: "/admissions/:id",
    access: "staff",
    async handler(ctx) {
      const id = v.id(ctx.params.id, "Admission");
      const body = await ctx.json();
      const isAdmin = ctx.user.role === "admin";
      const summary = {};
      for (const [name, [label, max]] of Object.entries(SUMMARY_FIELDS)) summary[name] = v.text(body[name], label, { max });
      summary.follow_up_on = v.date(body.follow_up_on, "Follow-up date");
      const changes = [];

      await db.tx(async (t) => {
        const current = await t.one("select * from admissions where id = $1 for update", [id]);
        if (!current) throw notFound("Admission");
        await t.query(
          `update admissions set diagnosis = $2, procedures = $3, treatment = $4, condition_on_discharge = $5,
             medications = $6, advice = $7, follow_up_on = $8, updated_by = $9, updated_at = now() where id = $1`,
          [id, summary.diagnosis, summary.procedures, summary.treatment, summary.condition_on_discharge, summary.medications, summary.advice, summary.follow_up_on, ctx.user.id]
        );
        changes.push("discharge summary");

        if (current.status === "admitted") {
          const doctorId = v.id(body.doctor_id, "Doctor", { required: true });
          const doctor = await t.one("select id from doctors where id = $1 and active", [doctorId]);
          if (!doctor) v.fail("Choose an active doctor.");
          await t.query(
            `update admissions set doctor_id = $2, department_id = $3, reason = $4, attendant_name = $5,
               attendant_relation = $6, attendant_mobile = $7 where id = $1`,
            [id, doctorId, v.id(body.department_id, "Department"), v.text(body.reason, "Reason for admission", { required: true, max: 1000 }),
              v.text(body.attendant_name, "Attendant name", { max: 100 }), v.text(body.attendant_relation, "Attendant relation", { max: 40 }),
              v.mobile(body.attendant_mobile, "Attendant mobile")]
          );
          const bedId = v.id(body.bed_id, "Bed", { required: true });
          if (bedId !== current.bed_id) {
            const bed = await t.one("select * from beds where id = $1 and active for update", [bedId]);
            if (!bed) v.fail("Choose an active bed.");
            const busy = await t.one("select 1 from admissions where bed_id = $1 and status = 'admitted' and id <> $2", [bedId, id]);
            if (busy) throw new HttpError(409, `Bed ${bed.ward} ${bed.bed_no} is occupied.`);
            await t.query("update admissions set bed_id = $2 where id = $1", [id, bedId]);
            changes.push(`moved to ${bed.ward} ${bed.bed_no}`);
          }
          if (isAdmin) {
            const bedRate = v.decimal(body.bed_rate, "Bed rate per day", { min: 0, max: 1000000, required: true });
            const discount = v.decimal(body.discount, "Discount", { min: 0, max: 10000000 }) || 0;
            if (bedRate !== current.bed_rate) changes.push(`bed rate ${current.bed_rate} to ${bedRate}`);
            if (discount !== current.discount) changes.push(`discount ${current.discount} to ${discount}`);
            await t.query("update admissions set bed_rate = $2, discount = $3 where id = $1", [id, bedRate, discount]);
          }
        }
        await audit(t, ctx.user, "update", "admission", id, `${format.ip(current.ip_no)}: ${changes.join(", ")}`);
      });
      return detail(db, id);
    }
  },
  {
    method: "POST",
    path: "/admissions/:id/items",
    access: "staff",
    async handler(ctx) {
      const id = v.id(ctx.params.id, "Admission");
      const items = itemsFrom((await ctx.json()).items);
      if (!items.length) v.fail("Add at least one charge.");
      await db.tx(async (t) => {
        const admission = await lockAdmitted(t, id);
        await insertItems(t, { admission_id: id }, items, ctx.user);
        await audit(t, ctx.user, "add_charges", "admission", id,
          `${format.ip(admission.ip_no)}: ${items.map((i) => `${i.description} ${i.qty} x ${i.rate}`).join("; ")}`);
      });
      return detail(db, id);
    }
  },
  {
    method: "DELETE",
    path: "/admissions/:id/items/:itemId",
    access: "admin",
    async handler(ctx) {
      const id = v.id(ctx.params.id, "Admission");
      const itemId = v.id(ctx.params.itemId, "Charge");
      await db.tx(async (t) => {
        const admission = await lockAdmitted(t, id);
        const item = await t.one("delete from bill_items where id = $1 and admission_id = $2 returning *", [itemId, id]);
        if (!item) throw notFound("Charge");
        await audit(t, ctx.user, "remove_charge", "admission", id, `${format.ip(admission.ip_no)}: ${item.description} ${item.qty} x ${item.rate}`);
      });
      return detail(db, id);
    }
  },
  {
    method: "POST",
    path: "/admissions/:id/payments",
    access: "staff",
    async handler(ctx) {
      const id = v.id(ctx.params.id, "Admission");
      const body = await ctx.json();
      const kind = v.oneOf(body.kind, "Payment type", ["advance", "final", "refund"], { required: true });
      const amount = v.decimal(body.amount, "Amount", { min: 0.01, max: 10000000, required: true });
      const payment = paymentFields(body);
      const receipt = await db.tx(async (t) => {
        const admission = await lockAdmitted(t, id);
        const { bill } = await admissionBill(t, id);
        if (kind === "refund" && amount > round2(bill.paid - bill.refunded)) v.fail("A refund cannot be more than the amount paid.");
        if (kind === "final" && amount > bill.balance) v.fail(`The balance due is ${bill.balance}. Take an advance instead if the patient wants to pay more.`);
        const row = await insertPayment(t, { patient_id: admission.patient_id, admission_id: id, kind, amount, ...payment }, ctx.user);
        await audit(t, ctx.user, "payment", "admission", id, `${format.ip(admission.ip_no)}: ${kind} ${amount} by ${payment.mode}, ${format.receipt(row.receipt_no)}`);
        return row;
      });
      return { ...(await detail(db, id)), payment_id: receipt.id };
    }
  },
  {
    method: "POST",
    path: "/admissions/:id/discharge",
    access: "staff",
    async handler(ctx) {
      const id = v.id(ctx.params.id, "Admission");
      const body = await ctx.json();
      const at = v.timestamp(body.discharged_at, "Discharge time") || new Date().toISOString();
      await db.tx(async (t) => {
        const admission = await lockAdmitted(t, id);
        if (new Date(at) < new Date(admission.admitted_at)) v.fail("Discharge time cannot be before the admission time.");
        if (new Date(at) > new Date(Date.now() + 5 * 60000)) v.fail("Discharge time cannot be in the future.");
        if (!admission.diagnosis) v.fail("Fill in the diagnosis in the discharge summary before discharging.");
        const { bill } = await admissionBill(t, id, { at });
        if (Math.abs(bill.balance) >= 0.01) {
          throw new HttpError(409, bill.balance > 0
            ? `Collect the balance of ${bill.balance} before discharge.`
            : `The patient has paid ${-bill.balance} more than the bill. Record a refund before discharge.`);
        }
        await t.query("update admissions set status = 'discharged', discharged_at = $2, updated_by = $3, updated_at = now() where id = $1", [id, at, ctx.user.id]);
        await audit(t, ctx.user, "discharge", "admission", id, `${format.ip(admission.ip_no)}, bill ${bill.net}`);
      });
      return detail(db, id);
    }
  },
  {
    method: "POST",
    path: "/admissions/:id/cancel",
    access: "admin",
    async handler(ctx) {
      const id = v.id(ctx.params.id, "Admission");
      const reason = v.text((await ctx.json()).reason, "Reason", { required: true, max: 300 });
      await db.tx(async (t) => {
        const admission = await lockAdmitted(t, id);
        const live = await t.one("select count(*) as n from payments where admission_id = $1 and cancelled_at is null", [id]);
        if (live.n > 0) throw new HttpError(409, "Cancel or refund this admission's receipts first.");
        await t.query("update admissions set status = 'cancelled', cancel_reason = $2, updated_by = $3, updated_at = now() where id = $1", [id, reason, ctx.user.id]);
        await audit(t, ctx.user, "cancel", "admission", id, `${format.ip(admission.ip_no)}: ${reason}`);
      });
      return detail(db, id);
    }
  }
];
