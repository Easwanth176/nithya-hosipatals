import { h, fmt, button, rupeesInWords } from "../ui.js";
import { get, hospital } from "../api.js";

const KIND_TITLE = { op: "OP Receipt", advance: "Advance Receipt", final: "Final Payment Receipt", refund: "Refund Voucher" };

function letterhead(info, title) {
  return h("header", { class: "doc-head" },
    h("img", { src: "/logo/nithya-logo-240.png", alt: "", width: 84, height: 68 }),
    h("div", null, h("p", { class: "doc-name" }, info.hospital_name), h("p", null, info.hospital_address), h("p", null, `Phone ${info.hospital_phone}`)),
    h("p", { class: "doc-title" }, title)
  );
}

function rows(pairs) {
  return h("dl", { class: "doc-facts" }, pairs.filter(([, value]) => value !== null && value !== undefined && value !== "").map(([label, value]) => h("div", null, h("dt", null, label), h("dd", null, value))));
}

function patientPairs(p) {
  return [
    ["Patient", fmt.name(p)],
    ["Patient ID", fmt.patient(p.patient_no)],
    ["Age / gender", fmt.ageGender(p)],
    ["Relation", fmt.relation(p)],
    ["Mobile", p.mobile],
    ["Address", [p.village, p.town].filter(Boolean).join(", ")]
  ];
}

function itemTable(lines, total) {
  return h("table", { class: "doc-table" },
    h("thead", null, h("tr", null, h("th", null, "#"), h("th", null, "Particulars"), h("th", { class: "num" }, "Qty"), h("th", { class: "num" }, "Rate"), h("th", { class: "num" }, "Amount"))),
    h("tbody", null, lines.map((line, i) => h("tr", null, h("td", null, i + 1), h("td", null, line.description), h("td", { class: "num" }, line.qty), h("td", { class: "num" }, fmt.money(line.rate)), h("td", { class: "num" }, fmt.money(line.qty * line.rate))))),
    total !== undefined ? h("tfoot", null, h("tr", null, h("td", { colspan: 4 }, "Total"), h("td", { class: "num" }, fmt.money(total)))) : null
  );
}

async function receiptDoc(id, info) {
  const { payment: pay, patient, visit, items, admission } = await get(`/payments/${id}`);
  return h("article", { class: "doc doc-receipt" },
    letterhead(info, KIND_TITLE[pay.kind]),
    pay.cancelled_at ? h("p", { class: "doc-void" }, `CANCELLED on ${fmt.dateTime(pay.cancelled_at)}: ${pay.cancel_reason}`) : null,
    rows([
      ["Receipt no", fmt.receipt(pay.receipt_no)],
      ["Date", fmt.dateTime(pay.received_at)],
      ...patientPairs(patient),
      visit ? ["OPD no", `${fmt.op(visit.reg_seq)} (${fmt.date(visit.visit_day)})`] : null,
      visit ? ["Doctor", `${visit.doctor_name}${visit.doctor_qualification ? `, ${visit.doctor_qualification}` : ""}`] : null,
      visit && visit.valid_till ? ["Valid", `${visit.visits_allowed} visits till ${fmt.date(visit.valid_till)}`] : null,
      admission ? ["IP no", fmt.ip(admission.ip_no)] : null,
      admission ? ["Bed / doctor", `${admission.ward} ${admission.bed_no} · ${admission.doctor_name}`] : null
    ].filter(Boolean)),
    items.length ? itemTable(items, pay.amount) : h("p", { class: "doc-amount" }, `${pay.kind === "refund" ? "Refunded" : "Received"}: ${fmt.money(pay.amount)}`),
    h("p", { class: "doc-words" }, `${pay.kind === "refund" ? "Refunded" : "Received with thanks"}: ${rupeesInWords(pay.amount)}`),
    h("p", null, `Paid by ${pay.mode}${pay.reference ? ` (${pay.reference})` : ""}`),
    h("footer", { class: "doc-foot" }, h("p", null, info.receipt_footer), h("p", { class: "sign" }, `Received by ${pay.received_by || ""}`))
  );
}

async function billDoc(id, info) {
  const { admission: a, patient, items, payments, bill } = await get(`/admissions/${id}`);
  const live = payments.filter((p) => !p.cancelled_at);
  const lines = [{ description: `Bed charges, ${a.ward} ${a.bed_no}`, qty: bill.days, rate: a.bed_rate }, ...items];
  return h("article", { class: "doc" },
    letterhead(info, a.status === "discharged" ? "Final Bill" : "Interim Bill"),
    rows([
      ["IP no", fmt.ip(a.ip_no)],
      ...patientPairs(patient),
      ["Doctor", a.doctor_name],
      ["Admitted", fmt.dateTime(a.admitted_at)],
      ["Discharged", a.discharged_at ? fmt.dateTime(a.discharged_at) : `Not yet (bill as of ${fmt.dateTime(new Date())})`]
    ]),
    itemTable(lines, bill.total),
    h("table", { class: "doc-table doc-totals" }, h("tbody", null,
      bill.discount ? h("tr", null, h("td", null, "Discount"), h("td", { class: "num" }, `− ${fmt.money(bill.discount)}`)) : null,
      h("tr", null, h("td", null, "Net bill"), h("td", { class: "num" }, fmt.money(bill.net))),
      live.map((p) => h("tr", null, h("td", null, `${p.kind === "refund" ? "Refund" : "Paid"} · ${fmt.receipt(p.receipt_no)} · ${fmt.date(p.received_at)} · ${p.mode}`), h("td", { class: "num" }, `${p.kind === "refund" ? "+" : "−"} ${fmt.money(p.amount)}`))),
      h("tr", { class: "strong" }, h("td", null, bill.balance >= 0 ? "Balance due" : "To refund"), h("td", { class: "num" }, fmt.money(Math.abs(bill.balance))))
    )),
    h("p", { class: "doc-words" }, `Net bill: ${rupeesInWords(bill.net)}`),
    h("footer", { class: "doc-foot" }, h("p", { class: "sign" }, "Authorised signatory"))
  );
}

async function summaryDoc(id, info) {
  const { admission: a, patient } = await get(`/admissions/${id}`);
  const section = (title, text) => (text ? h("section", { class: "doc-section" }, h("h3", null, title), h("p", { class: "pre" }, text)) : null);
  return h("article", { class: "doc" },
    letterhead(info, "Discharge Summary"),
    rows([
      ["IP no", fmt.ip(a.ip_no)],
      ...patientPairs(patient),
      ["Consultant", `${a.doctor_name}${a.doctor_qualification ? `, ${a.doctor_qualification}` : ""}`],
      ["Department", a.department_name],
      ["Admitted", fmt.dateTime(a.admitted_at)],
      ["Discharged", a.discharged_at ? fmt.dateTime(a.discharged_at) : "—"]
    ]),
    section("Reason for admission", a.reason),
    section("Diagnosis", a.diagnosis),
    section("Procedures / operation", a.procedures),
    section("Treatment given", a.treatment),
    section("Condition on discharge", a.condition_on_discharge),
    section("Medicines on discharge", a.medications),
    section("Advice", a.advice),
    a.follow_up_on ? section("Follow-up", `Please come for review on ${fmt.date(a.follow_up_on)}. In an emergency call ${info.hospital_phone} at any hour.`) : null,
    h("footer", { class: "doc-foot" }, h("p", { class: "sign" }, `${a.doctor_name}`))
  );
}

export async function printView({ params, query }) {
  const info = await hospital();
  const builders = { receipt: receiptDoc, bill: billDoc, summary: summaryDoc };
  const build = builders[params.kind];
  if (!build) throw new Error("Unknown printout.");
  const doc = await build(params.id, info);
  const back = query.get("back") || "#/";
  if (query.get("auto") === "1") window.setTimeout(() => window.print(), 400);
  return h("div", { class: "print-page" },
    h("div", { class: "print-bar no-print" },
      h("a", { href: back.startsWith("#/") ? back : "#/", class: "btn btn-secondary" }, "← Back"),
      button("Print", { onclick: () => window.print(), autofocus: true })
    ),
    doc
  );
}
