import { h, field, input, button, fmt, table, card, pageHead, link, readForm, todayIso, statusBadge } from "../ui.js";
import { get } from "../api.js";
import { navigate } from "../app.js";

const KIND = { op: "OP visits", advance: "IP advances", final: "IP final payments", refund: "Refunds" };

export async function reportsView({ query }) {
  const from = query.get("from") || todayIso();
  const to = query.get("to") || from;
  const data = await get(`/reports/collection?from=${from}&to=${to}`);
  const net = data.by_mode.reduce((s, r) => s + r.total, 0);
  const filters = h("form", { class: "filters no-print" },
    field("From", input("from", { type: "date", value: from })),
    field("To", input("to", { type: "date", value: to })),
    h("button", { type: "submit", class: "btn" }, "Show"),
    button("Print", { class: "btn btn-secondary", onclick: () => window.print() })
  );
  filters.addEventListener("submit", (event) => {
    event.preventDefault();
    const v = readForm(filters);
    navigate(`#/reports?from=${v.from}&to=${v.to}`);
  });
  return h("div", { class: "report" },
    pageHead(`Collection ${from === to ? fmt.date(from) : `${fmt.date(from)} to ${fmt.date(to)}`}`),
    card(null, filters),
    h("div", { class: "stats" },
      h("div", { class: "stat" }, h("span", { class: "stat-value" }, fmt.money(net)), h("span", { class: "stat-label" }, "Net collection")),
      data.by_mode.map((r) => h("div", { class: "stat" }, h("span", { class: "stat-value" }, fmt.money(r.total)), h("span", { class: "stat-label" }, `${r.mode} · ${r.n} receipts`)))
    ),
    card("By type", table([
      { label: "Type", render: (r) => KIND[r.kind] },
      { label: "Receipts", key: "n", cls: "num" },
      { label: "Amount", cls: "num", render: (r) => (r.kind === "refund" ? `− ${fmt.money(r.total)}` : fmt.money(r.total)) }
    ], data.by_kind, { empty: "No receipts in this period." })),
    card("Receipts", table([
      { label: "Receipt", render: (r) => link(`#/print/receipt/${r.id}?back=${encodeURIComponent(location.hash)}`, fmt.receipt(r.receipt_no)) },
      { label: "Time", render: (r) => fmt.dateTime(r.received_at) },
      { label: "Patient", render: (r) => link(`#/patients/${r.patient_id}`, `${fmt.name(r)} (${fmt.patient(r.patient_no)})`) },
      { label: "Type", render: (r) => KIND[r.kind] },
      { label: "Mode", render: (r) => [r.mode, r.reference].filter(Boolean).join(" · ") },
      { label: "Amount", cls: "num", render: (r) => (r.kind === "refund" ? `− ${fmt.money(r.amount)}` : fmt.money(r.amount)) },
      { label: "By", key: "received_by" },
      { label: "", render: (r) => (r.cancelled_at ? statusBadge("cancelled") : "") }
    ], data.receipts, { empty: "No receipts in this period." }))
  );
}
