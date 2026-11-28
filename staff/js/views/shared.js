import { h, clear, field, input, select, textarea, fmt, debounce } from "../ui.js";
import { get } from "../api.js";

export const TITLES = ["", "Mrs.", "Ms.", "Miss", "Mr.", "Baby", "Master", "Dr."];
export const RELATIONS = ["", "W/O", "D/O", "S/O", "C/O", "M/O", "F/O"];
export const BLOOD_GROUPS = ["", "A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];
export const PAYMENT_MODES = ["Cash", "UPI", "Card", "Cheque", "Bank transfer"];
export const PATIENT_KEYS = ["title", "first_name", "surname", "gender", "dob", "age_years", "relation_type", "relation_name", "mobile", "phone", "address", "village", "town", "district", "blood_group"];

export function patientFields() {
  const dob = input("dob", { type: "date", max: new Date().toISOString().slice(0, 10) });
  const age = input("age_years", { type: "number", min: 0, max: 130, inputmode: "numeric" });
  dob.addEventListener("change", () => {
    if (!dob.value) return;
    const born = new Date(`${dob.value}T00:00:00`);
    const now = new Date();
    let years = now.getFullYear() - born.getFullYear();
    if (now < new Date(now.getFullYear(), born.getMonth(), born.getDate())) years--;
    age.value = Math.max(0, years);
  });
  return h("div", { class: "grid grid-patient" },
    field("Title", select("title", TITLES, { value: "Mrs." }), { cls: "c-2" }),
    field("Patient name", input("first_name", { required: true, autocomplete: "off" }), { required: true, cls: "c-5 c-full" }),
    field("Surname", input("surname"), { cls: "c-5" }),
    field("Gender", select("gender", ["Female", "Male", "Other"], { value: "Female" }), { required: true, cls: "c-3" }),
    field("Age (yrs)", age, { required: true, cls: "c-2" }),
    field("Date of birth", dob, { cls: "c-4" }),
    field("Blood group", select("blood_group", BLOOD_GROUPS), { cls: "c-3" }),
    field("Relation", select("relation_type", RELATIONS, { value: "W/O" }), { cls: "c-2" }),
    field("Relation name", input("relation_name"), { cls: "c-5" }),
    field("Mobile", input("mobile", { type: "tel", inputmode: "tel", required: true, maxlength: 14 }), { required: true, cls: "c-5" }),
    field("Address", input("address"), { cls: "c-8 c-full" }),
    field("Other phone", input("phone", { type: "tel", inputmode: "tel" }), { cls: "c-4" }),
    field("Village / Mandal", input("village"), { cls: "c-4" }),
    field("Town", input("town", { value: "Gudivada" }), { cls: "c-4" }),
    field("District", input("district", { value: "Krishna" }), { cls: "c-4" })
  );
}

export function pickPatientValues(values) {
  const out = {};
  for (const key of PATIENT_KEYS) out[key] = values[key] ?? "";
  return out;
}

export function patientPicker(onPick, { placeholder = "Name, mobile number or Patient ID (PAT/…)", autofocus = false } = {}) {
  const box = input("patient_search", { type: "search", placeholder, autofocus, "aria-label": "Find a patient", form: "none" });
  const list = h("ul", { class: "picker-results", role: "listbox", hidden: true });
  let results = [];
  let active = -1;

  function show(rows) {
    results = rows;
    active = rows.length ? 0 : -1;
    clear(list, rows.length
      ? rows.map((p, i) => h("li", { role: "option", class: i === 0 ? "is-active" : "", "aria-selected": i === 0 ? "true" : "false", onmousedown: (event) => { event.preventDefault(); choose(i); } },
        h("strong", null, fmt.name(p)), " ",
        h("span", { class: "muted" }, [fmt.patient(p.patient_no), fmt.ageGender(p), fmt.relation(p), p.mobile, p.town].filter(Boolean).join(" · ")),
        p.admitted ? h("span", { class: "badge badge-info" }, "admitted") : null))
      : h("li", { class: "muted" }, "No patient found. Fill in the details below to register a new one."));
    list.hidden = false;
  }

  function choose(i) {
    const p = results[i];
    if (!p) return;
    list.hidden = true;
    box.value = "";
    onPick(p);
  }

  const search = debounce(async () => {
    const q = box.value.trim();
    if (q.length < 2) { list.hidden = true; return; }
    try {
      const { patients } = await get(`/patients?q=${encodeURIComponent(q)}`);
      if (box.value.trim() === q) show(patients);
    } catch (err) { list.hidden = true; }
  }, 250);

  box.addEventListener("input", search);
  box.addEventListener("blur", () => { list.hidden = true; });
  box.addEventListener("keydown", (event) => {
    if (list.hidden || !results.length) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      active = (active + (event.key === "ArrowDown" ? 1 : -1) + results.length) % results.length;
      [...list.children].forEach((li, i) => { li.classList.toggle("is-active", i === active); li.setAttribute("aria-selected", i === active ? "true" : "false"); });
    } else if (event.key === "Enter") {
      event.preventDefault();
      choose(active);
    } else if (event.key === "Escape") {
      list.hidden = true;
    }
  });
  return h("div", { class: "picker" }, box, list);
}

export function patientSummary(p) {
  return h("div", { class: "patient-summary" },
    h("strong", null, fmt.name(p)),
    h("span", null, [fmt.patient(p.patient_no), fmt.ageGender(p), fmt.relation(p), p.mobile, [p.village, p.town].filter(Boolean).join(", ")].filter(Boolean).join(" · "))
  );
}

export function paymentFields({ withAmount = false } = {}) {
  return [
    withAmount ? field("Amount (₹)", input("amount", { type: "number", min: 0, step: "0.01", inputmode: "decimal" }), { required: true }) : null,
    field("Payment mode", select("mode", PAYMENT_MODES, { value: "Cash" })),
    field("Reference", input("reference", { placeholder: "UPI / card / cheque no." }))
  ];
}

export { textarea };
