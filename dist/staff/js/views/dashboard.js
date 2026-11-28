import { h, fmt, table, card, pageHead, link } from "../ui.js";
import { get } from "../api.js";
import { navigate } from "../app.js";
import { patientPicker } from "./shared.js";

function stat(label, value, href) {
  return h("a", { class: "stat", href }, h("span", { class: "stat-value" }, value), h("span", { class: "stat-label" }, label));
}

export async function dashboardView({ user }) {
  const { stats, recent } = await get("/dashboard");
  const greeting = new Date().getHours() < 12 ? "Good morning" : new Date().getHours() < 17 ? "Good afternoon" : "Good evening";
  return h("div", null,
    pageHead(`${greeting}, ${user.full_name.split(" ")[0]}`,
      link("#/op/new", "New OP registration", { class: "btn" }),
      link("#/ipd/new", "Admit a patient", { class: "btn btn-secondary" })
    ),
    h("div", { class: "stats" },
      stat("OP visits today", stats.op_today, "#/op"),
      stat("New patients today", stats.new_patients_today, "#/op"),
      stat("Collected today", fmt.money(stats.collected_today), "#/reports"),
      stat(`In-patients (${stats.beds} beds)`, stats.admitted, "#/ipd"),
      stat("New web requests", stats.new_requests, "#/requests")
    ),
    card("Find a patient", patientPicker((p) => navigate(`#/patients/${p.id}`), { autofocus: true })),
    card("Today's OP visits",
      table([
        { label: "Time", render: (v) => fmt.time(v.visited_at) },
        { label: "Reg. no", render: (v) => fmt.op(v.reg_seq) },
        { label: "Patient", render: (v) => fmt.name(v) },
        { label: "Pat. no", render: (v) => fmt.patient(v.patient_no) },
        { label: "Doctor", key: "doctor_name" },
        { label: "Type", key: "kind" }
      ], recent, { empty: "No OP visits yet today.", onRow: (v) => navigate(`#/op/${v.id}`) }),
      link("#/op", "All OP visits →")
    )
  );
}
