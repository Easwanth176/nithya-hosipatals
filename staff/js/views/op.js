import { h, clear, field, input, select, textarea, button, busy, toast, showError, readForm, fillForm, fmt, table, card, pageHead, link, statusBadge, confirmDialog, todayIso, badge } from "../ui.js";
import { get, post, put, masters } from "../api.js";
import { navigate, onLeave } from "../app.js";
import { patientFields, patientPicker, pickPatientValues, patientSummary, PATIENT_KEYS, PAYMENT_MODES } from "./shared.js";

function bmi(weight, height) {
  const w = Number(weight);
  const hm = Number(height) / 100;
  return w > 0 && hm > 0 ? (w / (hm * hm)).toFixed(1) : "";
}

function vitalsFields() {
  const weight = input("weight_kg", { type: "number", min: 0, step: "0.1", inputmode: "decimal" });
  const height = input("height_cm", { type: "number", min: 0, step: "0.1", inputmode: "decimal" });
  const out = h("output", { class: "readout" }, "—");
  const update = () => { out.textContent = bmi(weight.value, height.value) || "—"; };
  weight.addEventListener("input", update);
  height.addEventListener("input", update);
  return {
    update,
    el: h("div", { class: "grid grid-vitals" },
      field("Weight (kg)", weight),
      field("Height (cm)", height),
      field("BMI", out),
      field("Temp (°F)", input("temp", { inputmode: "decimal", placeholder: "98.6" })),
      field("B.P.", input("bp", { placeholder: "120/80" }))
    )
  };
}

const REFERENCE_HINTS = { UPI: "UPI transaction ID", Card: "Last 4 digits of the card", Cheque: "Cheque number", "Bank transfer": "Transaction reference" };

export async function opRegisterView({ query }) {
  const m = await masters(true);
  const doctors = m.doctors.filter((d) => d.active);
  const departments = m.departments.filter((d) => d.active);
  const services = m.services.filter((s) => s.active);
  if (!doctors.length) {
    return card("OP registration", h("p", null, "No active doctor is set up yet. An admin must add one under Doctors, fees & beds."));
  }

  const state = { patient: null, review: [], items: [], dirty: false, requestId: query.get("request") || "" };

  const patientId = h("strong", { class: "pid" }, "New patient");
  const regInfo = h("span", { class: "muted" }, `Reg. date ${fmt.dateTime(new Date())} · OPD number is given when saved`);
  const existingNote = h("p", { class: "notice", hidden: true });
  const picker = patientPicker(selectPatient, { autofocus: true });
  const newPatientBtn = button("New patient", { class: "btn btn-secondary btn-small", hidden: true, onclick: () => resetPatient() });
  const vitals = vitalsFields();

  const department = select("department_id", departments.map((d) => [d.id, d.name]));
  const doctor = select("doctor_id", []);
  const kindNew = h("input", { type: "radio", name: "kind", value: "new", checked: true });
  const kindReview = h("input", { type: "radio", name: "kind", value: "review", disabled: true });
  const reviewInfo = h("p", { class: "hint" });
  const validity = h("p", { class: "hint" });

  const itemsBody = h("tbody");
  const totalOut = h("strong", { class: "total" }, fmt.money(0));
  const serviceSelect = select("service_pick", [["", "Add a service…"], ...services.map((s) => [s.id, `${s.name} · ${fmt.money(s.rate)}`])], { form: "none", "aria-label": "Add a service" });
  const modeSelect = select("mode", PAYMENT_MODES, { value: "Cash" });
  const reference = input("reference");
  const referenceField = field("Reference", reference);
  function onMode() {
    const cash = modeSelect.value === "Cash";
    referenceField.hidden = cash;
    if (cash) reference.value = "";
    reference.placeholder = REFERENCE_HINTS[modeSelect.value] || "";
  }

  const saveBtn = h("button", { type: "submit", class: "btn" }, "Save ", h("kbd", null, "F3"));
  const printBtn = button(["Save & print ", h("kbd", null, "F10")], { class: "btn btn-pink", onclick: () => save(true) });
  const clearBtn = button(["Clear ", h("kbd", null, "Esc")], { class: "btn btn-secondary", onclick: () => confirmClear() });

  const form = h("form", { class: "op-form", novalidate: true },
    h("div", { class: "op-head" },
      h("div", null, h("span", { class: "muted" }, "Patient ID "), patientId),
      regInfo
    ),
    h("div", { class: "op-columns" },
      h("section", { class: "card" },
        h("div", { class: "card-title-row" }, h("h2", { class: "card-title" }, "Patient"), newPatientBtn),
        field("Find an existing patient", picker, { wide: true, hint: "Type at least 2 letters. Leave empty to register a new patient." }),
        existingNote,
        patientFields(),
        h("h3", { class: "sub-title" }, "Vitals"),
        vitals.el
      ),
      h("section", { class: "card" },
        h("h2", { class: "card-title" }, "Visit"),
        h("div", { class: "grid grid-2" },
          field("Department", department, { required: true, wide: true }),
          field("Doctor", doctor, { required: true, wide: true }),
          h("fieldset", { class: "field wide radio-row" },
            h("legend", { class: "field-label" }, "Visit type"),
            h("label", null, kindNew, " New consultation"),
            h("label", null, kindReview, " Free review visit"),
            validity,
            reviewInfo
          ),
          field("Complaint", textarea("complaint", { rows: 2 }), { wide: true }),
          field("Referral doctor", input("referral_doctor")),
          field("Consulting doctor", input("consult_doctor")),
          field("Narration", textarea("narration", { rows: 2 }), { wide: true })
        )
      )
    ),
    h("section", { class: "card" },
      h("h2", { class: "card-title" }, "Charges and payment"),
      h("div", { class: "charges" },
        h("div", { class: "charges-main" },
          h("div", { class: "charges-toolbar" },
            serviceSelect,
            button("+ Other charge", { class: "btn btn-secondary btn-small", onclick: () => addItem({ description: "", qty: 1, rate: 0 }, true) })
          ),
          h("div", { class: "table-wrap" },
            h("table", { class: "data charges-table" },
              h("thead", null, h("tr", null, h("th", null, "Charge"), h("th", { class: "num col-qty" }, "Qty"), h("th", { class: "num col-rate" }, "Rate (₹)"), h("th", { class: "num col-amount" }, "Amount"), h("th", { class: "col-remove" }, h("span", { class: "visually-hidden" }, "Remove")))),
              itemsBody
            )
          )
        ),
        h("div", { class: "pay-panel" },
          h("div", { class: "pay-total" }, h("span", null, "Total"), totalOut),
          field("Payment mode", modeSelect),
          referenceField
        )
      )
    ),
    h("div", { class: "sticky-actions" }, clearBtn, h("span", { class: "spacer" }), saveBtn, printBtn)
  );

  function fillDoctors() {
    const dep = Number(department.value);
    const list = doctors.filter((d) => !dep || !d.department_id || d.department_id === dep);
    const previous = Number(doctor.value);
    clear(doctor, list.map((d) => h("option", { value: d.id }, `${d.name}${d.qualification ? `, ${d.qualification}` : ""}`)));
    if (list.some((d) => d.id === previous)) doctor.value = previous;
    onDoctor();
  }

  function currentDoctor() {
    return doctors.find((d) => d.id === Number(doctor.value));
  }

  function onDoctor() {
    const d = currentDoctor();
    if (!d) return;
    validity.textContent = d.visits_allowed > 1
      ? `A paid consultation covers ${d.visits_allowed} visits within ${d.validity_days} days.`
      : "Each visit is charged.";
    const option = state.review.find((o) => o.doctor_id === d.id);
    kindReview.disabled = !option;
    reviewInfo.textContent = option
      ? `Free review available: ${option.remaining} of ${option.visits_allowed} visits left, valid till ${fmt.date(option.valid_till)}.`
      : state.patient ? "No free review left with this doctor." : "";
    if (option) kindReview.checked = true;
    else kindNew.checked = true;
    onKind();
  }

  function onKind() {
    const d = currentDoctor();
    const review = kindReview.checked;
    state.items = state.items.filter((item) => !item.auto);
    if (!review && d) state.items.unshift({ auto: true, service_id: null, description: "Consultancy Fee", qty: 1, rate: d.consultation_fee });
    renderItems();
  }

  function addItem(item, focus = false) {
    state.items.push({ ...item });
    renderItems();
    if (focus) itemsBody.querySelector("tr:last-child input")?.focus();
  }

  function renderItems() {
    const total = state.items.reduce((sum, item) => sum + Math.round(Number(item.qty || 0) * Number(item.rate || 0) * 100) / 100, 0);
    totalOut.textContent = fmt.money(total);
    clear(itemsBody, state.items.length ? state.items.map((item, i) => {
      const amount = h("td", { class: "num" }, fmt.money(Number(item.qty || 0) * Number(item.rate || 0)));
      const bind = (key) => (event) => { item[key] = event.target.value; item.auto = item.auto && key !== "description"; state.dirty = true; amount.textContent = fmt.money(Number(item.qty || 0) * Number(item.rate || 0)); totalOut.textContent = fmt.money(state.items.reduce((s, it) => s + Number(it.qty || 0) * Number(it.rate || 0), 0)); };
      return h("tr", null,
        h("td", null, h("input", { value: item.description, form: "none", "aria-label": "Charge name", oninput: bind("description") })),
        h("td", { class: "num" }, h("input", { type: "number", min: 1, step: 1, value: item.qty, form: "none", "aria-label": "Quantity", oninput: bind("qty") })),
        h("td", { class: "num" }, h("input", { type: "number", min: 0, step: "0.01", value: item.rate, form: "none", "aria-label": "Rate", oninput: bind("rate") })),
        amount,
        h("td", { class: "col-remove" }, button("×", { class: "btn btn-ghost icon-btn", "aria-label": `Remove ${item.description || "charge"}`, title: "Remove", onclick: () => { state.items.splice(i, 1); renderItems(); } }))
      );
    }) : h("tr", null, h("td", { colspan: 5, class: "empty" }, "No charges. A free review visit needs none.")));
  }

  async function selectPatient(p) {
    try {
      const detail = await get(`/patients/${p.id}`);
      state.patient = detail.patient;
      state.review = detail.review;
      const values = {};
      for (const key of PATIENT_KEYS) values[key] = detail.patient[key] ?? "";
      fillForm(form, values);
      patientId.textContent = fmt.patient(detail.patient.patient_no);
      const admitted = detail.admissions.find((a) => a.status === "admitted");
      const last = detail.visits.find((v) => v.status === "active");
      existingNote.textContent = [
        "Existing patient. Changes to these details are saved with the visit.",
        last ? `Last visit ${fmt.date(last.visit_day)} with ${last.doctor_name}.` : "",
        admitted ? `Currently admitted (${fmt.ip(admitted.ip_no)}).` : ""
      ].filter(Boolean).join(" ");
      existingNote.hidden = false;
      newPatientBtn.hidden = false;
      onDoctor();
      form.querySelector("[name=complaint]").focus();
    } catch (err) {
      showError(err);
    }
  }

  function resetPatient() {
    state.patient = null;
    state.review = [];
    patientId.textContent = "New patient";
    existingNote.hidden = true;
    newPatientBtn.hidden = true;
    for (const key of PATIENT_KEYS) {
      const el = form.elements[key];
      if (el) el.value = el.defaultValue ?? "";
    }
    fillForm(form, { title: "Mrs.", gender: "Female", relation_type: "W/O", town: "Gudivada", district: "Krishna", blood_group: "" });
    onDoctor();
  }

  function resetAll() {
    form.reset();
    state.items = [];
    state.dirty = false;
    state.requestId = "";
    resetPatient();
    fillDoctors();
    vitals.update();
    onMode();
    regInfo.textContent = `Reg. date ${fmt.dateTime(new Date())} · OPD number is given when saved`;
    picker.querySelector("input").focus();
  }

  async function confirmClear() {
    if (state.dirty && !(await confirmDialog("Clear the form?", "The details typed so far will be lost.", { confirm: "Clear" }))) return;
    resetAll();
  }

  function payload() {
    const values = readForm(form);
    const doc = currentDoctor();
    const kind = kindReview.checked ? "review" : "new";
    const option = state.review.find((o) => o.doctor_id === (doc && doc.id));
    return {
      patient_id: state.patient ? state.patient.id : null,
      patient: pickPatientValues(values),
      department_id: values.department_id,
      doctor_id: values.doctor_id,
      kind,
      review_of: kind === "review" && option ? option.visit_id : null,
      referral_doctor: values.referral_doctor,
      consult_doctor: values.consult_doctor,
      temp: values.temp,
      weight_kg: values.weight_kg,
      height_cm: values.height_cm,
      bp: values.bp,
      complaint: values.complaint,
      narration: values.narration,
      items: state.items.map((item) => ({ service_id: item.service_id, description: item.description, qty: item.qty, rate: item.rate })),
      payment: { mode: values.mode, reference: values.reference }
    };
  }

  function check(data) {
    const p = data.patient;
    if (!p.first_name) return ["first_name", "Enter the patient's name."];
    if (!p.age_years && p.age_years !== "0" && !p.dob) return ["age_years", "Enter the age or the date of birth."];
    if (p.mobile.replace(/\D/g, "").length < 10) return ["mobile", "Enter a 10-digit mobile number."];
    if (data.items.some((item) => !item.description)) return [null, "Every charge needs a name."];
    return null;
  }

  let saving = false;
  async function save(print) {
    if (saving) return;
    const data = payload();
    const problem = check(data);
    if (problem) {
      showError(new Error(problem[1]));
      if (problem[0]) form.elements[problem[0]].focus();
      return;
    }
    saving = true;
    await busy(saveBtn, async () => {
      try {
        const result = await post("/op-visits", data);
        if (state.requestId) {
          await put(`/requests/${state.requestId}`, { status: "booked", patient_id: result.patient_id, staff_note: "Registered for OP" }).catch(() => {});
        }
        const detail = await get(`/op-visits/${result.visit_id}`);
        const label = `${fmt.op(detail.visit.reg_seq)} registered for ${fmt.name(detail.patient)} (${fmt.patient(detail.patient.patient_no)}).`;
        if (print && result.payment_id) {
          navigate(`#/print/receipt/${result.payment_id}?auto=1&back=${encodeURIComponent("#/op/new")}`);
          return;
        }
        toast(label, { action: result.payment_id ? { href: `#/print/receipt/${result.payment_id}?back=${encodeURIComponent("#/op/new")}`, label: "Print receipt" } : { href: `#/op/${result.visit_id}`, label: "Open visit" } });
        resetAll();
      } catch (err) {
        showError(err);
      } finally {
        saving = false;
      }
    });
  }

  form.addEventListener("submit", (event) => { event.preventDefault(); save(false); });
  form.addEventListener("input", () => { state.dirty = true; });
  department.addEventListener("change", fillDoctors);
  modeSelect.addEventListener("change", onMode);
  doctor.addEventListener("change", onDoctor);
  kindNew.addEventListener("change", onKind);
  kindReview.addEventListener("change", onKind);
  serviceSelect.addEventListener("change", () => {
    const s = services.find((x) => x.id === Number(serviceSelect.value));
    if (s) addItem({ service_id: s.id, description: s.name, qty: 1, rate: s.rate });
    serviceSelect.value = "";
  });

  const keys = (event) => {
    if (document.querySelector("dialog[open]")) return;
    if (event.key === "F3") { event.preventDefault(); save(false); }
    else if (event.key === "F10") { event.preventDefault(); save(true); }
    else if (event.key === "Escape" && !event.target.closest(".picker")) { event.preventDefault(); confirmClear(); }
  };
  document.addEventListener("keydown", keys);
  onLeave(() => document.removeEventListener("keydown", keys));

  fillDoctors();
  onMode();
  if (query.get("patient")) {
    selectPatient({ id: query.get("patient") });
  } else {
    resetPatient();
    if (query.get("name")) form.elements.first_name.value = query.get("name");
    if (query.get("mobile")) form.elements.mobile.value = query.get("mobile");
  }

  return h("div", null, pageHead("OP registration"), form);
}

export async function opListView({ query }) {
  const today = todayIso();
  const filters = h("form", { class: "filters" },
    field("From", input("from", { type: "date", value: query.get("from") || today })),
    field("To", input("to", { type: "date", value: query.get("to") || today })),
    field("Quick search", input("q", { type: "search", value: query.get("q") || "", placeholder: "Name, mobile, PAT no or OPD no" }), { cls: "grow" }),
    h("button", { type: "submit", class: "btn" }, "Show")
  );
  const results = h("div");
  async function load() {
    const values = readForm(filters);
    const params = new URLSearchParams(values);
    history.replaceState(null, "", `#/op?${params}`);
    try {
      const { visits } = await get(`/op-visits?${params}`);
      const active = visits.filter((v) => v.status === "active");
      const total = active.reduce((s, v) => s + v.total, 0);
      clear(results, table([
        { label: "Reg. date", render: (v) => fmt.dateTime(v.visited_at) },
        { label: "Reg. no", render: (v) => fmt.op(v.reg_seq) },
        { label: "Pat. no", render: (v) => fmt.patient(v.patient_no) },
        { label: "Patient name", render: (v) => link(`#/patients/${v.patient_id}`, fmt.name(v)) },
        { label: "Town", key: "town" },
        { label: "Doctor", key: "doctor_name" },
        { label: "Type", render: (v) => (v.kind === "review" ? badge("review", "info") : "new") },
        { label: "Amount", cls: "num", render: (v) => fmt.money(v.total) },
        { label: "Mode", render: (v) => v.mode || "—" },
        { label: "Status", render: (v) => statusBadge(v.status) },
        { label: "", render: (v) => (v.payment_id ? link(`#/print/receipt/${v.payment_id}?back=${encodeURIComponent(location.hash)}`, "Receipt") : "") }
      ], visits, {
        empty: "No OP visits in this period.",
        onRow: (v) => navigate(`#/op/${v.id}`),
        footer: h("tr", null, h("td", { colspan: 7 }, `${active.length} visits`), h("td", { class: "num" }, h("strong", null, fmt.money(total))), h("td", { colspan: 3 }))
      }));
    } catch (err) {
      showError(err);
    }
  }
  filters.addEventListener("submit", (event) => { event.preventDefault(); load(); });
  await load();
  return h("div", null, pageHead("OP visits", link("#/op/new", "New OP registration", { class: "btn" })), card(null, filters), results);
}

export async function opVisitView({ params, user }) {
  const data = await get(`/op-visits/${params.id}`);
  const { visit, patient, items, payments } = data;
  const vitals = vitalsFields();
  const saveBtn = h("button", { type: "submit", class: "btn" }, "Save changes");
  const form = h("form", { class: "card", novalidate: true },
    h("h2", { class: "card-title" }, "Clinical details"),
    vitals.el,
    h("div", { class: "grid grid-2 gap-top" },
      field("Complaint", textarea("complaint", { rows: 2 }), { wide: true }),
      field("Referral doctor", input("referral_doctor")),
      field("Consulting doctor", input("consult_doctor")),
      field("Narration", textarea("narration", { rows: 3 }), { wide: true })
    ),
    visit.status === "active" ? h("div", { class: "form-actions" }, saveBtn) : null
  );
  fillForm(form, visit);
  vitals.update();
  if (visit.status !== "active") for (const el of form.elements) el.disabled = true;
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    await busy(saveBtn, async () => {
      try {
        await put(`/op-visits/${visit.id}`, readForm(form));
        toast("Visit updated.");
      } catch (err) { showError(err); }
    });
  });

  const actions = [
    link(`#/patients/${patient.id}`, "Patient record", { class: "btn btn-secondary" }),
    link(`#/op/new?patient=${patient.id}`, "New visit for this patient", { class: "btn btn-secondary" })
  ];
  if (user.role === "admin" && visit.status === "active") {
    actions.push(button("Cancel visit", {
      class: "btn btn-danger",
      onclick: async () => {
        const reason = await confirmDialog("Cancel this visit?", "The visit and its receipt are marked cancelled. The money must be returned to the patient.", { confirm: "Cancel visit", danger: true, reason: true });
        if (!reason) return;
        try {
          await post(`/op-visits/${visit.id}/cancel`, { reason });
          toast("Visit cancelled.");
          navigate(`#/op/${visit.id}`);
        } catch (err) { showError(err); }
      }
    }));
  }

  return h("div", null,
    pageHead(`${fmt.op(visit.reg_seq)} · ${fmt.date(visit.visit_day)}`, ...actions),
    h("div", { class: "card" },
      patientSummary(patient),
      h("dl", { class: "facts" },
        h("div", null, h("dt", null, "Registered"), h("dd", null, `${fmt.dateTime(visit.visited_at)} by ${visit.created_by_name || "—"}`)),
        h("div", null, h("dt", null, "Doctor"), h("dd", null, `${visit.doctor_name}${visit.department_name ? ` · ${visit.department_name}` : ""}`)),
        h("div", null, h("dt", null, "Visit type"), h("dd", null, visit.kind === "review" ? "Free review" : "New consultation")),
        visit.valid_till ? h("div", null, h("dt", null, "Valid"), h("dd", null, `${visit.visits_allowed} visits till ${fmt.date(visit.valid_till)}`)) : null,
        h("div", null, h("dt", null, "Status"), h("dd", null, statusBadge(visit.status), visit.cancel_reason ? ` ${visit.cancel_reason}` : "")),
        h("div", { class: "wide" }, h("dt", null, "Complaint"), h("dd", null, visit.complaint || "—"))
      )
    ),
    form,
    card("Charges",
      table([
        { label: "Charge", key: "description" },
        { label: "Qty", key: "qty", cls: "num" },
        { label: "Rate", cls: "num", render: (i) => fmt.money(i.rate) },
        { label: "Amount", cls: "num", render: (i) => fmt.money(i.qty * i.rate) }
      ], items, { empty: "No charges (free review)." }),
      table([
        { label: "Receipt", render: (p) => fmt.receipt(p.receipt_no) },
        { label: "Date", render: (p) => fmt.dateTime(p.received_at) },
        { label: "Mode", render: (p) => [p.mode, p.reference].filter(Boolean).join(" · ") },
        { label: "Amount", cls: "num", render: (p) => fmt.money(p.amount) },
        { label: "Status", render: (p) => (p.cancelled_at ? statusBadge("cancelled") : statusBadge("active")) },
        { label: "", render: (p) => link(`#/print/receipt/${p.id}?back=${encodeURIComponent(location.hash)}`, "Print") }
      ], payments, { empty: "No receipt." })
    )
  );
}
