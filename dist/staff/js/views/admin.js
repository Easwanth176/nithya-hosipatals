import { h, clear, field, input, select, button, busy, toast, showError, readForm, fillForm, fmt, table, card, pageHead, modal, badge, confirmDialog } from "../ui.js";
import { get, post, put, masters, hospital } from "../api.js";
import { navigate } from "../app.js";
import { session } from "../app.js";

function showPassword(username, password) {
  const copy = button("Copy", { class: "btn btn-secondary btn-small" });
  copy.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(password); copy.textContent = "Copied"; } catch (err) { copy.textContent = "Copy it by hand"; }
  });
  modal("Temporary password", h("div", null,
    h("p", null, `Give this password to ${username} in person. It is shown only once and must be changed at first sign-in.`),
    h("p", { class: "temp-password" }, h("code", null, password), " ", copy)
  ), { actions: [button("Done", { onclick: (event) => event.target.closest("dialog").close() })] });
}

export async function usersView() {
  const { users } = await get("/users");
  const add = h("form", { class: "inline-form", novalidate: true },
    field("Full name", input("full_name", { required: true })),
    field("Username", input("username", { required: true, autocapitalize: "none", spellcheck: "false", placeholder: "e.g. lakshmi" })),
    field("Role", select("role", [["receptionist", "Receptionist"], ["admin", "Admin"]])),
    h("button", { type: "submit", class: "btn" }, "Create login")
  );
  add.addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      const { user, temporary_password: pw } = await post("/users", readForm(add));
      showPassword(user.username, pw);
      add.reset();
      navigateSoon();
    } catch (err) { showError(err); }
  });

  function navigateSoon() {
    document.querySelector("dialog")?.addEventListener("close", () => navigate("#/admin/users"));
  }

  function edit(u) {
    const form = h("form", { novalidate: true },
      field("Full name", input("full_name", { value: u.full_name })),
      field("Role", select("role", [["receptionist", "Receptionist"], ["admin", "Admin"]], { value: u.role })),
      h("label", { class: "check" }, h("input", { type: "checkbox", name: "active", checked: u.active }), " Login is active")
    );
    const save = button("Save");
    const dialog = modal(`Edit ${u.username}`, form, { actions: [button("Cancel", { class: "btn btn-secondary", onclick: () => dialog.close() }), save] });
    save.addEventListener("click", async () => {
      try {
        await put(`/users/${u.id}`, readForm(form));
        dialog.close();
        toast("Login updated.");
        navigate("#/admin/users");
      } catch (err) { showError(err); }
    });
  }

  async function reset(u) {
    if (!(await confirmDialog(`Reset the password for ${u.username}?`, "They are signed out everywhere and get a new temporary password.", { confirm: "Reset password" }))) return;
    try {
      const { temporary_password: pw } = await post(`/users/${u.id}/reset-password`);
      showPassword(u.username, pw);
      if (u.id === session.user.id) navigateSoon();
    } catch (err) { showError(err); }
  }

  return h("div", null,
    pageHead("Staff logins"),
    card("Add a login", h("p", { class: "muted" }, "Receptionists can register patients, run OP and IPD billing, answer web requests and manage website photos. Only admins can manage logins, fees, discounts, cancellations and deletions."), add),
    card(null, table([
      { label: "Name", key: "full_name" },
      { label: "Username", key: "username" },
      { label: "Role", render: (u) => badge(u.role, u.role === "admin" ? "info" : "neutral") },
      { label: "Status", render: (u) => [!u.active ? badge("disabled", "danger") : badge("active", "ok"), u.locked ? badge("locked", "warn") : null, u.must_change_password ? badge("temporary password", "warn") : null] },
      { label: "Last sign-in", render: (u) => (u.last_login_at ? fmt.dateTime(u.last_login_at) : "never") },
      { label: "", render: (u) => h("span", { class: "inline" }, button("Edit", { class: "btn btn-ghost btn-small", onclick: () => edit(u) }), button("Reset password", { class: "btn btn-ghost btn-small", onclick: () => reset(u) })) }
    ], users))
  );
}

const MASTER_TABS = {
  doctors: {
    title: "Doctors",
    columns: (m) => [
      { label: "Name", key: "name" },
      { label: "Qualification", key: "qualification" },
      { label: "Department", render: (d) => (m.departments.find((x) => x.id === d.department_id) || {}).name || "—" },
      { label: "Fee", cls: "num", render: (d) => fmt.money(d.consultation_fee) },
      { label: "Validity", render: (d) => `${d.visits_allowed} visits / ${d.validity_days} days` }
    ],
    fields: (m) => [
      field("Name", input("name", { required: true, placeholder: "Dr …" }), { required: true }),
      field("Qualification", input("qualification")),
      field("Department", select("department_id", [["", "—"], ...m.departments.map((d) => [d.id, d.name])])),
      field("Consultation fee (₹)", input("consultation_fee", { type: "number", min: 0, step: "0.01", value: 0 })),
      field("Visits per paid consultation", input("visits_allowed", { type: "number", min: 1, max: 20, value: 1 }), { hint: "Including the paid visit. 3 means two free reviews." }),
      field("Valid for (days)", input("validity_days", { type: "number", min: 0, max: 365, value: 7 }))
    ]
  },
  departments: {
    title: "Departments",
    columns: () => [{ label: "Name", key: "name" }],
    fields: () => [field("Name", input("name", { required: true }), { required: true })]
  },
  services: {
    title: "Services & charges",
    columns: () => [{ label: "Name", key: "name" }, { label: "Category", key: "category" }, { label: "Rate", cls: "num", render: (s) => fmt.money(s.rate) }],
    fields: () => [
      field("Name", input("name", { required: true, placeholder: "e.g. Ultrasound scan" }), { required: true }),
      field("Category", input("category", { placeholder: "Lab, Scan, Procedure, Pharmacy…" })),
      field("Rate (₹)", input("rate", { type: "number", min: 0, step: "0.01", value: 0 }))
    ]
  },
  beds: {
    title: "Wards & beds",
    columns: () => [{ label: "Ward / room", key: "ward" }, { label: "Bed", key: "bed_no" }, { label: "Rate per day", cls: "num", render: (b) => fmt.money(b.daily_rate) }],
    fields: () => [
      field("Ward / room", input("ward", { required: true, placeholder: "e.g. General ward, Room 101" }), { required: true }),
      field("Bed number", input("bed_no", { required: true })),
      field("Rate per day (₹)", input("daily_rate", { type: "number", min: 0, step: "0.01", value: 0 }))
    ]
  }
};

export async function mastersView({ query }) {
  const m = await masters(true);
  const tab = MASTER_TABS[query.get("tab")] ? query.get("tab") : "doctors";
  const spec = MASTER_TABS[tab];

  function open(row) {
    const form = h("form", { class: "grid grid-2", novalidate: true }, spec.fields(m),
      h("label", { class: "check" }, h("input", { type: "checkbox", name: "active", checked: row ? row.active : true }), " Active"));
    if (row) fillForm(form, row);
    const save = button("Save");
    const dialog = modal(row ? `Edit ${row.name || `${row.ward} ${row.bed_no}`}` : `Add to ${spec.title.toLowerCase()}`, form, {
      actions: [button("Cancel", { class: "btn btn-secondary", onclick: () => dialog.close() }), save]
    });
    save.addEventListener("click", () => busy(save, async () => {
      const values = readForm(form);
      try {
        if (row) await put(`/masters/${tab}/${row.id}`, values);
        else await post(`/masters/${tab}`, values);
        dialog.close();
        toast("Saved.");
        await masters(true);
        navigate(`#/admin/masters?tab=${tab}`);
      } catch (err) { showError(err); }
    }));
  }

  return h("div", null,
    pageHead("Doctors, fees & beds", button(`Add ${tab === "services" ? "service" : tab.slice(0, -1)}`, { onclick: () => open(null) })),
    h("div", { class: "tabs" }, Object.entries(MASTER_TABS).map(([key, t]) => h("a", { href: `#/admin/masters?tab=${key}`, "aria-selected": key === tab ? "true" : "false" }, t.title))),
    card(null, table([
      ...spec.columns(m),
      { label: "Status", render: (r) => (r.active ? badge("active", "ok") : badge("inactive", "neutral")) }
    ], m[tab], { empty: "Nothing added yet.", onRow: open }))
  );
}

export async function settingsView() {
  const data = await get("/settings");
  const save = h("button", { type: "submit", class: "btn" }, "Save settings");
  const form = h("form", { class: "stack", novalidate: true },
    card("Printed on receipts and bills",
      h("div", { class: "grid grid-2" },
        field("Hospital name", input("hospital_name"), { required: true }),
        field("Phone", input("hospital_phone"), { required: true }),
        field("Address", input("hospital_address"), { wide: true, required: true }),
        field("Receipt footer", input("receipt_footer"), { wide: true })
      )
    ),
    card("Numbering",
      h("p", { class: "muted" }, "Set these once, so new numbers continue from the old desktop software. Numbers can only move forward."),
      h("div", { class: "grid grid-3" },
        field("Next Patient ID (PAT/…)", input("next_patient_no", { type: "number", min: 1 })),
        field("Next IP number", input("next_ip_no", { type: "number", min: 1 })),
        field("Next receipt number", input("next_receipt_no", { type: "number", min: 1 }))
      ),
      h("p", { class: "hint" }, "OPD numbers start again from 00001 every day.")
    ),
    h("div", { class: "form-actions" }, save)
  );
  fillForm(form, { ...data.hospital, ...data.numbering });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const v = readForm(form);
    await busy(save, async () => {
      try {
        await put("/settings", {
          hospital: { hospital_name: v.hospital_name, hospital_phone: v.hospital_phone, hospital_address: v.hospital_address, receipt_footer: v.receipt_footer },
          numbering: { next_patient_no: v.next_patient_no, next_ip_no: v.next_ip_no, next_receipt_no: v.next_receipt_no }
        });
        await hospital(true);
        toast("Settings saved.");
        navigate("#/admin/settings");
      } catch (err) { showError(err); }
    });
  });
  return h("div", null, pageHead("Hospital settings"), form);
}

export async function auditView() {
  const holder = h("div");
  const entries = [];
  const more = button("Load older entries", { class: "btn btn-secondary" });
  async function load() {
    const before = entries.length ? `?before=${entries[entries.length - 1].id}` : "";
    const { entries: page } = await get(`/audit${before}`);
    entries.push(...page);
    more.hidden = page.length < 100;
    clear(holder, table([
      { label: "When", render: (e) => fmt.dateTime(e.at) },
      { label: "Who", render: (e) => e.full_name || "Website visitor" },
      { label: "Action", key: "action" },
      { label: "Record", render: (e) => `${e.entity}${e.entity_id ? ` #${e.entity_id}` : ""}` },
      { label: "Details", key: "detail" }
    ], entries, { empty: "No activity yet." }));
  }
  more.addEventListener("click", () => busy(more, () => load().catch(showError)));
  await load();
  return h("div", null, pageHead("Activity log"), h("p", { class: "muted" }, "Every change made in the portal, newest first."), card(null, holder, more));
}
