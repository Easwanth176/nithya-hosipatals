import { h, clear, field, input, button, busy, toast, showError, readForm, fillForm, fmt, table, card, pageHead, link, statusBadge, confirmDialog, debounce, badge } from "../ui.js";
import { get, put, del } from "../api.js";
import { navigate } from "../app.js";
import { patientFields, pickPatientValues, PATIENT_KEYS } from "./shared.js";

export async function patientListView({ query }) {
  const box = input("q", { type: "search", value: query.get("q") || "", placeholder: "Name, mobile number or Patient ID", autofocus: true, "aria-label": "Search patients" });
  const results = h("div");
  async function load() {
    const q = box.value.trim();
    history.replaceState(null, "", q ? `#/patients?q=${encodeURIComponent(q)}` : "#/patients");
    try {
      const { patients } = await get(`/patients?q=${encodeURIComponent(q)}`);
      clear(results, h("p", { class: "muted" }, q ? `${patients.length} found` : "Recently updated patients"), table([
        { label: "Patient ID", render: (p) => fmt.patient(p.patient_no) },
        { label: "Name", render: (p) => link(`#/patients/${p.id}`, fmt.name(p)) },
        { label: "Age / gender", render: (p) => fmt.ageGender(p) },
        { label: "Relation", render: (p) => fmt.relation(p) },
        { label: "Mobile", key: "mobile" },
        { label: "Town", render: (p) => [p.village, p.town].filter(Boolean).join(", ") },
        { label: "Last visit", render: (p) => fmt.date(p.last_visit) },
        { label: "", render: (p) => (p.admitted ? badge("admitted", "info") : "") }
      ], patients, { empty: "No patient matches. Register a new patient from OP registration.", onRow: (p) => navigate(`#/patients/${p.id}`) }));
    } catch (err) {
      showError(err);
    }
  }
  box.addEventListener("input", debounce(load, 300));
  await load();
  return h("div", null, pageHead("Patients", link("#/op/new", "Register new patient", { class: "btn" })), card(null, field("Search", box, { wide: true })), results);
}

export async function patientView({ params, user }) {
  const data = await get(`/patients/${params.id}`);
  const { patient, visits, admissions, payments, review } = data;
  const admitted = admissions.find((a) => a.status === "admitted");

  const saveBtn = h("button", { type: "submit", class: "btn" }, "Save details");
  const form = h("form", { class: "card", novalidate: true, hidden: true },
    h("h2", { class: "card-title" }, "Edit patient details"),
    patientFields(),
    h("div", { class: "form-actions" }, button("Cancel", { class: "btn btn-secondary", onclick: () => { form.hidden = true; } }), saveBtn)
  );
  const values = {};
  for (const key of PATIENT_KEYS) values[key] = patient[key] ?? "";
  fillForm(form, values);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    await busy(saveBtn, async () => {
      try {
        await put(`/patients/${patient.id}`, pickPatientValues(readForm(form)));
        toast("Patient details saved.");
        navigate(`#/patients/${patient.id}`);
      } catch (err) { showError(err); }
    });
  });

  const actions = [
    link(`#/op/new?patient=${patient.id}`, "New OP visit", { class: "btn" }),
    admitted
      ? link(`#/ipd/${admitted.id}`, `Admitted · ${fmt.ip(admitted.ip_no)}`, { class: "btn btn-secondary" })
      : link(`#/ipd/new?patient=${patient.id}`, "Admit", { class: "btn btn-secondary" }),
    button("Edit details", { class: "btn btn-secondary", onclick: () => { form.hidden = false; form.querySelector("input").focus(); } })
  ];
  if (user.role === "admin" && !visits.length && !admissions.length && !payments.length) {
    actions.push(button("Delete", {
      class: "btn btn-danger",
      onclick: async () => {
        if (!(await confirmDialog("Delete this patient?", "This patient has no visits or receipts. The record is removed permanently.", { confirm: "Delete", danger: true }))) return;
        try {
          await del(`/patients/${patient.id}`);
          toast("Patient deleted.");
          navigate("#/patients");
        } catch (err) { showError(err); }
      }
    }));
  }

  return h("div", null,
    pageHead(fmt.name(patient), ...actions),
    h("div", { class: "card" },
      h("dl", { class: "facts" },
        h("div", null, h("dt", null, "Patient ID"), h("dd", null, fmt.patient(patient.patient_no))),
        h("div", null, h("dt", null, "Age / gender"), h("dd", null, fmt.ageGender(patient) + (patient.dob ? ` (born ${fmt.date(patient.dob)})` : ""))),
        h("div", null, h("dt", null, "Relation"), h("dd", null, fmt.relation(patient) || "—")),
        h("div", null, h("dt", null, "Mobile"), h("dd", null, h("a", { href: `tel:+91${patient.mobile}` }, patient.mobile), patient.phone ? ` · ${patient.phone}` : "")),
        h("div", null, h("dt", null, "Blood group"), h("dd", null, patient.blood_group || "—")),
        h("div", { class: "wide" }, h("dt", null, "Address"), h("dd", null, [patient.address, patient.village, patient.town, patient.district].filter(Boolean).join(", ") || "—")),
        h("div", null, h("dt", null, "Registered"), h("dd", null, fmt.dateTime(patient.created_at)))
      ),
      review.length ? h("p", { class: "notice" }, review.map((r) => `Free review available: ${r.remaining} of ${r.visits_allowed} visits left, valid till ${fmt.date(r.valid_till)}.`).join(" ")) : null
    ),
    form,
    card("OP visits", table([
      { label: "Date", render: (v) => fmt.dateTime(v.visited_at) },
      { label: "Reg. no", render: (v) => fmt.op(v.reg_seq) },
      { label: "Doctor", key: "doctor_name" },
      { label: "Type", render: (v) => (v.kind === "review" ? badge("review", "info") : "new") },
      { label: "Complaint", key: "complaint" },
      { label: "Amount", cls: "num", render: (v) => fmt.money(v.total) },
      { label: "Status", render: (v) => statusBadge(v.status) }
    ], visits, { empty: "No OP visits yet.", onRow: (v) => navigate(`#/op/${v.id}`) })),
    card("Admissions", table([
      { label: "IP no", render: (a) => fmt.ip(a.ip_no) },
      { label: "Admitted", render: (a) => fmt.dateTime(a.admitted_at) },
      { label: "Discharged", render: (a) => fmt.dateTime(a.discharged_at) },
      { label: "Bed", render: (a) => `${a.ward} ${a.bed_no}` },
      { label: "Doctor", key: "doctor_name" },
      { label: "Diagnosis", render: (a) => a.diagnosis || a.reason },
      { label: "Status", render: (a) => statusBadge(a.status) }
    ], admissions, { empty: "Never admitted.", onRow: (a) => navigate(`#/ipd/${a.id}`) })),
    card("Receipts", table([
      { label: "Receipt", render: (p) => fmt.receipt(p.receipt_no) },
      { label: "Date", render: (p) => fmt.dateTime(p.received_at) },
      { label: "For", render: (p) => ({ op: "OP visit", advance: "IP advance", final: "IP final bill", refund: "Refund" }[p.kind]) },
      { label: "Mode", key: "mode" },
      { label: "Amount", cls: "num", render: (p) => (p.kind === "refund" ? `− ${fmt.money(p.amount)}` : fmt.money(p.amount)) },
      { label: "Status", render: (p) => (p.cancelled_at ? statusBadge("cancelled") : "") },
      { label: "", render: (p) => link(`#/print/receipt/${p.id}?back=${encodeURIComponent(location.hash)}`, "Print") }
    ], payments, { empty: "No receipts." }))
  );
}
