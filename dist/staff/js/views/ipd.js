import { h, clear, field, input, select, textarea, button, busy, toast, showError, readForm, fillForm, fmt, table, card, pageHead, link, statusBadge, confirmDialog, localDateTimeValue } from "../ui.js";
import { get, post, put, del, masters } from "../api.js";
import { navigate } from "../app.js";
import { patientFields, patientPicker, pickPatientValues, patientSummary, paymentFields, PAYMENT_MODES } from "./shared.js";

const KIND_LABEL = { advance: "Advance", final: "Final payment", refund: "Refund", op: "OP" };

export async function ipdListView({ query }) {
  const status = query.get("status") || "admitted";
  const [{ beds }, { admissions }] = await Promise.all([
    get("/beds"),
    get(`/admissions?status=${encodeURIComponent(status)}&q=${encodeURIComponent(query.get("q") || "")}`)
  ]);
  const tabs = h("div", { class: "tabs", role: "tablist" },
    [["admitted", "Admitted"], ["discharged", "Discharged"], ["all", "All"]].map(([value, label]) =>
      h("a", { href: `#/ipd?status=${value}`, role: "tab", "aria-selected": value === status ? "true" : "false" }, label))
  );
  const search = h("form", { class: "filters" },
    field("Search", input("q", { type: "search", value: query.get("q") || "", placeholder: "Name, mobile, PAT no or IP no" }), { cls: "grow" }),
    h("button", { type: "submit", class: "btn" }, "Search")
  );
  search.addEventListener("submit", (event) => {
    event.preventDefault();
    navigate(`#/ipd?status=${status}&q=${encodeURIComponent(readForm(search).q)}`);
  });
  const activeBeds = beds.filter((b) => b.active || b.admission_id);
  const free = activeBeds.filter((b) => !b.admission_id).length;
  return h("div", null,
    pageHead("In-patients (IPD)", link("#/ipd/new", "Admit a patient", { class: "btn" })),
    card(`Beds · ${free} free of ${activeBeds.length}`,
      activeBeds.length
        ? h("div", { class: "bed-board" }, activeBeds.map((b) => b.admission_id
          ? h("a", { class: "bed is-busy", href: `#/ipd/${b.admission_id}` }, h("strong", null, `${b.ward} ${b.bed_no}`), h("span", null, fmt.name(b)), h("small", null, `${fmt.ip(b.ip_no)} · since ${fmt.date(b.admitted_at)}`))
          : h("div", { class: "bed" }, h("strong", null, `${b.ward} ${b.bed_no}`), h("span", null, "Free"), h("small", null, `${fmt.money(b.daily_rate)} / day`))))
        : h("p", { class: "muted" }, "No beds are set up. An admin can add wards and beds under Doctors, fees & beds.")
    ),
    card(null, tabs, search,
      table([
        { label: "IP no", render: (a) => fmt.ip(a.ip_no) },
        { label: "Patient", render: (a) => link(`#/patients/${a.patient_id}`, fmt.name(a)) },
        { label: "Pat. no", render: (a) => fmt.patient(a.patient_no) },
        { label: "Bed", render: (a) => `${a.ward} ${a.bed_no}` },
        { label: "Doctor", key: "doctor_name" },
        { label: "Admitted", render: (a) => fmt.dateTime(a.admitted_at) },
        { label: "Discharged", render: (a) => fmt.dateTime(a.discharged_at) },
        { label: "Status", render: (a) => statusBadge(a.status) }
      ], admissions, { empty: "No admissions here.", onRow: (a) => navigate(`#/ipd/${a.id}`) })
    )
  );
}

export async function admitView({ query }) {
  const [m, { beds }] = await Promise.all([masters(true), get("/beds")]);
  const doctors = m.doctors.filter((d) => d.active);
  const freeBeds = beds.filter((b) => b.active && !b.admission_id);
  if (!freeBeds.length) return card("Admit a patient", h("p", null, "No free bed. Discharge a patient or ask an admin to add beds."));
  if (!doctors.length) return card("Admit a patient", h("p", null, "No active doctor is set up yet."));

  let patient = null;
  const chosen = h("div", { class: "chosen" });
  const newFields = h("div", null, h("p", { class: "muted" }, "Not registered yet? Enter the patient's details:"), patientFields());
  const picker = patientPicker(choose, { autofocus: true });

  async function choose(p) {
    patient = p;
    clear(chosen, patientSummary(p), p.admitted ? h("p", { class: "form-error" }, "This patient is already admitted.") : null,
      button("Choose another patient", { class: "btn btn-ghost btn-small", onclick: () => { patient = null; clear(chosen); newFields.hidden = false; } }));
    newFields.hidden = true;
  }
  if (query.get("patient")) {
    try { choose((await get(`/patients/${query.get("patient")}`)).patient); } catch (err) { showError(err); }
  }

  const submit = h("button", { type: "submit", class: "btn" }, "Admit");
  const form = h("form", { class: "stack", novalidate: true },
    card("Patient", field("Find a registered patient", picker, { wide: true }), chosen, newFields),
    card("Admission",
      h("div", { class: "grid grid-3" },
        field("Doctor", select("doctor_id", doctors.map((d) => [d.id, d.name])), { required: true }),
        field("Department", select("department_id", [["", "Doctor's department"], ...m.departments.filter((d) => d.active).map((d) => [d.id, d.name])])),
        field("Bed", select("bed_id", freeBeds.map((b) => [b.id, `${b.ward} ${b.bed_no} · ${fmt.money(b.daily_rate)}/day`])), { required: true }),
        field("Admitted at", input("admitted_at", { type: "datetime-local", value: localDateTimeValue(), max: localDateTimeValue() }), { required: true }),
        field("Reason / provisional diagnosis", textarea("reason", { rows: 2 }), { wide: true, required: true }),
        field("Attendant name", input("attendant_name")),
        field("Relation to patient", input("attendant_relation", { placeholder: "Husband, mother…" })),
        field("Attendant mobile", input("attendant_mobile", { type: "tel", inputmode: "tel" }))
      )
    ),
    card("Advance (optional)", h("div", { class: "grid grid-3" }, paymentFields({ withAmount: true }))),
    h("div", { class: "sticky-actions" }, h("span", { class: "spacer" }), submit)
  );
  form.elements.amount.name = "advance";

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const values = readForm(form);
    if (!patient && !values.first_name) { showError(new Error("Pick a patient or enter the new patient's details.")); return; }
    if (!values.reason) { showError(new Error("Enter the reason for admission.")); form.elements.reason.focus(); return; }
    await busy(submit, async () => {
      try {
        const result = await post("/admissions", {
          patient_id: patient ? patient.id : null,
          patient: patient ? null : pickPatientValues(values),
          doctor_id: values.doctor_id,
          department_id: values.department_id || null,
          bed_id: values.bed_id,
          admitted_at: values.admitted_at ? new Date(values.admitted_at).toISOString() : null,
          reason: values.reason,
          attendant_name: values.attendant_name,
          attendant_relation: values.attendant_relation,
          attendant_mobile: values.attendant_mobile,
          advance: values.advance || 0,
          payment: { mode: values.mode, reference: values.reference }
        });
        toast("Patient admitted.", result.payment_id ? { action: { href: `#/print/receipt/${result.payment_id}?back=${encodeURIComponent(`#/ipd/${result.admission_id}`)}`, label: "Print advance receipt" } } : {});
        navigate(`#/ipd/${result.admission_id}`);
      } catch (err) { showError(err); }
    });
  });
  return h("div", null, pageHead("Admit a patient"), form);
}

export async function admissionView({ params, user }) {
  const [data, m, { beds }] = await Promise.all([get(`/admissions/${params.id}`), masters(true), get("/beds")]);
  const { admission: a, patient, items, payments, bill } = data;
  const isAdmin = user.role === "admin";
  const open = a.status === "admitted";
  const back = encodeURIComponent(`#/ipd/${a.id}`);
  const reload = () => navigate(`#/ipd/${a.id}`);

  const summary = h("dl", { class: "bill" },
    h("div", null, h("dt", null, `Bed charges (${bill.days} day${bill.days === 1 ? "" : "s"} × ${fmt.money(a.bed_rate)})`), h("dd", null, fmt.money(bill.bed_charge))),
    h("div", null, h("dt", null, "Other charges"), h("dd", null, fmt.money(bill.charges))),
    h("div", null, h("dt", null, "Total"), h("dd", null, fmt.money(bill.total))),
    bill.discount ? h("div", null, h("dt", null, "Discount"), h("dd", null, `− ${fmt.money(bill.discount)}`)) : null,
    h("div", null, h("dt", null, "Net bill"), h("dd", null, fmt.money(bill.net))),
    h("div", null, h("dt", null, "Paid"), h("dd", null, fmt.money(bill.paid))),
    bill.refunded ? h("div", null, h("dt", null, "Refunded"), h("dd", null, `− ${fmt.money(bill.refunded)}`)) : null,
    h("div", { class: `balance ${bill.balance > 0 ? "due" : ""}` }, h("dt", null, bill.balance >= 0 ? "Balance due" : "To refund"), h("dd", null, fmt.money(Math.abs(bill.balance))))
  );

  const actions = [
    link(`#/print/bill/${a.id}?back=${back}`, "Print bill", { class: "btn btn-secondary" }),
    link(`#/print/summary/${a.id}?back=${back}`, "Print discharge summary", { class: "btn btn-secondary" })
  ];
  if (open) {
    actions.push(button("Discharge", {
      class: "btn btn-pink",
      onclick: async () => {
        if (!a.diagnosis) { showError(new Error("Fill in and save the diagnosis in the discharge summary first.")); document.querySelector("[name=diagnosis]")?.focus(); return; }
        if (!(await confirmDialog("Discharge now?", `The bill is closed at the current time. Balance must be zero; now it is ${fmt.money(bill.balance)}.`, { confirm: "Discharge" }))) return;
        try {
          await post(`/admissions/${a.id}/discharge`, {});
          toast("Patient discharged.", { action: { href: `#/print/summary/${a.id}?back=${back}`, label: "Print discharge summary" } });
          reload();
        } catch (err) { showError(err); }
      }
    }));
    if (isAdmin) {
      actions.push(button("Cancel admission", {
        class: "btn btn-danger",
        onclick: async () => {
          const reason = await confirmDialog("Cancel this admission?", "Use this only for an admission entered by mistake. Receipts must be cancelled first.", { confirm: "Cancel admission", danger: true, reason: true });
          if (!reason) return;
          try { await post(`/admissions/${a.id}/cancel`, { reason }); toast("Admission cancelled."); reload(); } catch (err) { showError(err); }
        }
      }));
    }
  }

  const services = m.services.filter((s) => s.active);
  const chargeForm = h("form", { class: "inline-form", novalidate: true },
    field("Service", select("service_id", [["", "Other (type a name)"], ...services.map((s) => [s.id, `${s.name} · ${fmt.money(s.rate)}`])])),
    field("Charge name", input("description")),
    field("Qty", input("qty", { type: "number", min: 1, step: 1, value: 1, class: "short" })),
    field("Rate (₹)", input("rate", { type: "number", min: 0, step: "0.01", class: "short" })),
    h("button", { type: "submit", class: "btn" }, "Add charge")
  );
  chargeForm.elements.service_id.addEventListener("change", () => {
    const s = services.find((x) => x.id === Number(chargeForm.elements.service_id.value));
    if (s) { chargeForm.elements.description.value = s.name; chargeForm.elements.rate.value = s.rate; }
  });
  chargeForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const v = readForm(chargeForm);
    if (!v.description || v.rate === "") { showError(new Error("Enter the charge name and rate.")); return; }
    try {
      await post(`/admissions/${a.id}/items`, { items: [{ service_id: v.service_id || null, description: v.description, qty: v.qty || 1, rate: v.rate }] });
      toast("Charge added.");
      reload();
    } catch (err) { showError(err); }
  });

  const payForm = h("form", { class: "inline-form", novalidate: true },
    field("Type", select("kind", [["advance", "Advance"], ["final", "Final payment"], ["refund", "Refund"]], { value: bill.balance > 0 && bill.paid > 0 ? "final" : "advance" })),
    ...paymentFields({ withAmount: true }),
    h("button", { type: "submit", class: "btn" }, "Record payment")
  );
  if (bill.balance > 0) payForm.elements.amount.value = bill.balance;
  if (bill.balance < 0) { payForm.elements.kind.value = "refund"; payForm.elements.amount.value = -bill.balance; }
  payForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const v = readForm(payForm);
    if (!(Number(v.amount) > 0)) { showError(new Error("Enter the amount.")); return; }
    try {
      const result = await post(`/admissions/${a.id}/payments`, v);
      toast(`${KIND_LABEL[v.kind]} of ${fmt.money(v.amount)} recorded.`, { action: { href: `#/print/receipt/${result.payment_id}?back=${back}`, label: "Print receipt" } });
      reload();
    } catch (err) { showError(err); }
  });

  const doctors = m.doctors.filter((d) => d.active || d.id === a.doctor_id);
  const bedOptions = beds.filter((b) => b.id === a.bed_id || (b.active && !b.admission_id));
  const saveBtn = h("button", { type: "submit", class: "btn" }, "Save");
  const detailsForm = h("form", { class: "stack", novalidate: true },
    card("Admission details",
      h("div", { class: "grid grid-3" },
        field("Doctor", select("doctor_id", doctors.map((d) => [d.id, d.name]))),
        field("Department", select("department_id", [["", "—"], ...m.departments.map((d) => [d.id, d.name])])),
        field("Bed", select("bed_id", bedOptions.map((b) => [b.id, `${b.ward} ${b.bed_no}`]))),
        field("Reason / provisional diagnosis", textarea("reason", { rows: 2 }), { wide: true }),
        field("Attendant name", input("attendant_name")),
        field("Relation to patient", input("attendant_relation")),
        field("Attendant mobile", input("attendant_mobile", { type: "tel" })),
        isAdmin ? field("Bed rate per day (₹)", input("bed_rate", { type: "number", min: 0, step: "0.01" }), { hint: "Admin only. Applies to the whole stay." }) : null,
        isAdmin ? field("Discount (₹)", input("discount", { type: "number", min: 0, step: "0.01" }), { hint: "Admin only." }) : null
      )
    ),
    card("Discharge summary",
      h("div", { class: "grid grid-2" },
        field("Diagnosis", textarea("diagnosis", { rows: 2 }), { wide: true, required: true }),
        field("Procedures / operation", textarea("procedures", { rows: 2 }), { wide: true }),
        field("Treatment given", textarea("treatment", { rows: 4 }), { wide: true }),
        field("Condition on discharge", textarea("condition_on_discharge", { rows: 2 })),
        field("Follow-up on", input("follow_up_on", { type: "date" })),
        field("Medicines on discharge", textarea("medications", { rows: 4 }), { wide: true, hint: "One medicine per line: name, dose, how often, for how many days." }),
        field("Advice", textarea("advice", { rows: 3 }), { wide: true })
      )
    ),
    h("div", { class: "sticky-actions" }, h("span", { class: "spacer" }), saveBtn)
  );
  fillForm(detailsForm, a);
  if (!open) for (const name of ["doctor_id", "department_id", "bed_id", "reason", "attendant_name", "attendant_relation", "attendant_mobile", "bed_rate", "discount"]) {
    if (detailsForm.elements[name]) detailsForm.elements[name].disabled = true;
  }
  detailsForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const v = readForm(detailsForm);
    const body = { ...a, ...v, department_id: v.department_id || null, follow_up_on: v.follow_up_on || null };
    await busy(saveBtn, async () => {
      try { await put(`/admissions/${a.id}`, body); toast("Saved."); reload(); } catch (err) { showError(err); }
    });
  });

  return h("div", null,
    pageHead(`${fmt.ip(a.ip_no)} · ${fmt.name(patient)}`, ...actions),
    h("div", { class: "op-columns" },
      h("div", { class: "card" },
        h("div", { class: "card-title-row" }, patientSummary(patient), link(`#/patients/${patient.id}`, "Patient record")),
        h("dl", { class: "facts" },
          h("div", null, h("dt", null, "Status"), h("dd", null, statusBadge(a.status), a.cancel_reason ? ` ${a.cancel_reason}` : "")),
          h("div", null, h("dt", null, "Bed"), h("dd", null, `${a.ward} ${a.bed_no}`)),
          h("div", null, h("dt", null, "Doctor"), h("dd", null, a.doctor_name)),
          h("div", null, h("dt", null, "Admitted"), h("dd", null, fmt.dateTime(a.admitted_at))),
          h("div", null, h("dt", null, "Discharged"), h("dd", null, a.discharged_at ? fmt.dateTime(a.discharged_at) : "—")),
          h("div", null, h("dt", null, "Attendant"), h("dd", null, [a.attendant_name, a.attendant_relation, a.attendant_mobile].filter(Boolean).join(" · ") || "—"))
        )
      ),
      card(open ? "Bill so far" : "Final bill", summary)
    ),
    card("Charges",
      table([
        { label: "Date", render: (i) => fmt.date(i.charged_on) },
        { label: "Charge", key: "description" },
        { label: "Qty", key: "qty", cls: "num" },
        { label: "Rate", cls: "num", render: (i) => fmt.money(i.rate) },
        { label: "Amount", cls: "num", render: (i) => fmt.money(i.qty * i.rate) },
        { label: "", render: (i) => (isAdmin && open ? button("Remove", {
          class: "btn btn-ghost btn-small",
          onclick: async () => {
            if (!(await confirmDialog("Remove this charge?", `${i.description}: ${fmt.money(i.qty * i.rate)}`, { confirm: "Remove", danger: true }))) return;
            try { await del(`/admissions/${a.id}/items/${i.id}`); reload(); } catch (err) { showError(err); }
          }
        }) : "") }
      ], items, { empty: "No charges yet. Bed charges are added automatically." }),
      open ? chargeForm : null
    ),
    card("Payments",
      table([
        { label: "Receipt", render: (p) => fmt.receipt(p.receipt_no) },
        { label: "Date", render: (p) => fmt.dateTime(p.received_at) },
        { label: "Type", render: (p) => KIND_LABEL[p.kind] },
        { label: "Mode", render: (p) => [p.mode, p.reference].filter(Boolean).join(" · ") },
        { label: "Amount", cls: "num", render: (p) => (p.kind === "refund" ? `− ${fmt.money(p.amount)}` : fmt.money(p.amount)) },
        { label: "Status", render: (p) => (p.cancelled_at ? statusBadge("cancelled") : "") },
        { label: "", render: (p) => h("span", { class: "inline" },
          link(`#/print/receipt/${p.id}?back=${back}`, "Print"),
          isAdmin && open && !p.cancelled_at ? button("Cancel", {
            class: "btn btn-ghost btn-small",
            onclick: async () => {
              const reason = await confirmDialog("Cancel this receipt?", `${fmt.receipt(p.receipt_no)} · ${fmt.money(p.amount)}`, { confirm: "Cancel receipt", danger: true, reason: true });
              if (!reason) return;
              try { await post(`/payments/${p.id}/cancel`, { reason }); reload(); } catch (err) { showError(err); }
            }
          }) : null) }
      ], payments, { empty: "No payments yet." }),
      open ? payForm : null
    ),
    detailsForm
  );
}

export { PAYMENT_MODES };
