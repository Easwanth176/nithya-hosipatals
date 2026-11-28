import { h, clear, select, textarea, button, toast, showError, fmt, card, pageHead, statusBadge, field } from "../ui.js";
import { get, put } from "../api.js";

const FILTERS = [["open", "Open"], ["new", "New"], ["contacted", "Contacted"], ["booked", "Booked"], ["closed", "Closed"], ["all", "All"]];
const STATUS_LABELS = [["new", "New"], ["contacted", "Contacted"], ["booked", "Booked"], ["closed", "Closed"]];
const SLOT = { morning: "Morning", afternoon: "Afternoon", evening: "Evening" };

function requestCard(r) {
  const status = select("status", STATUS_LABELS, { value: r.status });
  const note = textarea("staff_note", { rows: 2, value: r.staff_note, placeholder: "What was agreed on the call" });
  const save = button("Save", { class: "btn btn-small" });
  const waText = encodeURIComponent(`Hello ${r.name}, this is Nithya Hospital about your consultation request.`);
  save.addEventListener("click", async () => {
    try {
      await put(`/requests/${r.id}`, { status: status.value, staff_note: note.value, patient_id: r.patient_id });
      toast("Request updated.");
      r.status = status.value;
      clear(badgeHolder, statusBadge(r.status));
    } catch (err) { showError(err); }
  });
  const badgeHolder = h("span", null, statusBadge(r.status));
  const registerHref = r.patient_id
    ? `#/op/new?patient=${r.patient_id}&request=${r.id}`
    : `#/op/new?name=${encodeURIComponent(r.name)}&mobile=${encodeURIComponent(r.phone)}&request=${r.id}`;
  return h("article", { class: `request-card status-${r.status}` },
    h("header", null,
      h("div", null, h("strong", null, r.name), " ", badgeHolder),
      h("span", { class: "muted" }, `Received ${fmt.dateTime(r.created_at)}`)
    ),
    h("dl", { class: "facts" },
      h("div", null, h("dt", null, "Phone"), h("dd", null, h("a", { href: `tel:+91${r.phone}` }, r.phone), " · ", h("a", { href: `https://wa.me/91${r.phone}?text=${waText}`, target: "_blank", rel: "noopener noreferrer" }, "WhatsApp"))),
      h("div", null, h("dt", null, "Call type"), h("dd", null, r.mode === "video" ? "Video" : "Phone")),
      h("div", null, h("dt", null, "Preferred"), h("dd", null, [fmt.date(r.preferred_day), SLOT[r.slot]].filter(Boolean).join(", ") || "—")),
      h("div", null, h("dt", null, "Concern"), h("dd", null, r.concern || "—")),
      r.doctor_pref ? h("div", null, h("dt", null, "Doctor"), h("dd", null, r.doctor_pref)) : null,
      h("div", { class: "wide" }, h("dt", null, "Note"), h("dd", { class: "pre" }, r.note)),
      r.handled_by_name ? h("div", { class: "wide" }, h("dt", null, "Last handled"), h("dd", null, `${r.handled_by_name}, ${fmt.dateTime(r.handled_at)}`)) : null
    ),
    h("div", { class: "request-actions" },
      field("Status", status),
      field("Staff note", note, { cls: "grow" }),
      save,
      h("a", { class: "btn btn-secondary btn-small", href: registerHref }, r.patient_id ? "New OP visit" : "Register as patient")
    )
  );
}

export async function requestsView({ query }) {
  const filter = query.get("status") || "open";
  const { requests } = await get(`/requests?status=${encodeURIComponent(filter)}`);
  return h("div", null,
    pageHead("Web consultation requests"),
    h("p", { class: "muted" }, "Requests sent from the website's Online consultation form. Call the person back, then set the status. Requests are deleted 180 days after they arrive unless still marked New."),
    h("div", { class: "tabs" }, FILTERS.map(([value, label]) => h("a", { href: `#/requests?status=${value}`, "aria-selected": value === filter ? "true" : "false" }, label))),
    requests.length ? h("div", { class: "request-list" }, requests.map(requestCard)) : card(null, h("p", { class: "muted" }, "No requests here."))
  );
}
