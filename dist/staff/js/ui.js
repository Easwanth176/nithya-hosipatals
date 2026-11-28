export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  let value;
  for (const [key, val] of Object.entries(props || {})) {
    if (val === null || val === undefined || val === false) continue;
    if (key === "class") el.className = val;
    else if (key === "dataset") Object.assign(el.dataset, val);
    else if (key === "value") value = val;
    else if (key.startsWith("on") && typeof val === "function") el.addEventListener(key.slice(2).toLowerCase(), val);
    else if (key === "checked" || key === "selected" || key === "disabled" || key === "hidden" || key === "required" || key === "readOnly" || key === "multiple") el[key] = Boolean(val);
    else el.setAttribute(key, val === true ? "" : String(val));
  }
  append(el, children);
  if (value !== undefined) el.value = value;
  return el;
}

export function append(el, children) {
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false || child === true) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}

export function clear(el, ...children) {
  el.replaceChildren();
  return append(el, children);
}

const moneyFormat = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2 });

export const fmt = {
  money: (n) => moneyFormat.format(Number(n || 0)),
  patient: (n) => `PAT/${n}`,
  op: (n) => `OPD/${String(n).padStart(5, "0")}`,
  ip: (n) => `IP/${String(n).padStart(5, "0")}`,
  receipt: (n) => `R/${String(n).padStart(6, "0")}`,
  date(value) {
    if (!value) return "";
    const plain = typeof value === "string" && value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (plain) return `${plain[3]}-${plain[2]}-${plain[1]}`;
    return new Date(value).toLocaleDateString("en-GB", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Asia/Kolkata" }).replace(/\//g, "-");
  },
  time(value) {
    return value ? new Date(value).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" }).toUpperCase() : "";
  },
  dateTime(value) {
    return value ? `${fmt.date(value)} ${fmt.time(value)}` : "";
  },
  name(p) {
    return [p.title, p.first_name, p.surname].filter(Boolean).join(" ");
  },
  ageGender(p) {
    return [p.age_years !== null && p.age_years !== undefined ? `${p.age_years} y` : "", p.gender].filter(Boolean).join(" / ");
  },
  relation(p) {
    return p.relation_type && p.relation_name ? `${p.relation_type} ${p.relation_name}` : "";
  }
};

export function todayIso() {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  return parts;
}

export function localDateTimeValue(date = new Date()) {
  const d = new Date(date);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

function belowHundred(n) {
  return n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ""}`;
}

function belowThousand(n) {
  const hundred = Math.floor(n / 100);
  const rest = n % 100;
  return [hundred ? `${ONES[hundred]} Hundred` : "", rest ? belowHundred(rest) : ""].filter(Boolean).join(" ");
}

export function rupeesInWords(amount) {
  const total = Math.round(Number(amount || 0) * 100);
  let rupees = Math.floor(total / 100);
  const paise = total % 100;
  if (!rupees && !paise) return "Zero Rupees Only";
  const parts = [];
  const crore = Math.floor(rupees / 10000000); rupees %= 10000000;
  const lakh = Math.floor(rupees / 100000); rupees %= 100000;
  const thousand = Math.floor(rupees / 1000); rupees %= 1000;
  if (crore) parts.push(`${belowThousand(crore)} Crore`);
  if (lakh) parts.push(`${belowHundred(lakh)} Lakh`);
  if (thousand) parts.push(`${belowHundred(thousand)} Thousand`);
  if (rupees) parts.push(belowThousand(rupees));
  const words = parts.length ? `${parts.join(" ")} Rupees` : "";
  return `${[words, paise ? `${belowHundred(paise)} Paise` : ""].filter(Boolean).join(" and ")} Only`;
}

export function toast(message, { type = "ok", action } = {}) {
  const holder = document.querySelector("#toasts");
  const item = h("div", { class: `toast toast-${type}` }, h("span", null, message), action ? h("a", { href: action.href, class: "toast-action" }, action.label) : null);
  item.addEventListener("click", (event) => { if (!event.target.closest("a")) item.remove(); });
  holder.append(item);
  while (holder.children.length > 3) holder.firstElementChild.remove();
  window.setTimeout(() => item.classList.add("is-leaving"), action ? 9000 : 4500);
  window.setTimeout(() => item.remove(), action ? 9400 : 4900);
}

export function showError(err) {
  toast(err && err.message ? err.message : String(err), { type: "error" });
}

export function field(label, control, { wide = false, hint = "", required = false, cls = "" } = {}) {
  return h("label", { class: `field${wide ? " wide" : ""}${cls ? ` ${cls}` : ""}` },
    h("span", { class: "field-label" }, label, required ? h("span", { class: "req", "aria-hidden": "true" }, " *") : null),
    control,
    hint ? h("span", { class: "hint" }, hint) : null
  );
}

export function input(name, props = {}) {
  return h("input", { name, type: "text", autocomplete: "off", ...props });
}

export function select(name, options, props = {}) {
  return h("select", { name, ...props },
    options.map((opt) => {
      const [value, label] = Array.isArray(opt) ? opt : [opt, opt === "" ? "—" : opt];
      return h("option", { value: String(value) }, label);
    })
  );
}

export function textarea(name, props = {}) {
  return h("textarea", { name, rows: 3, ...props });
}

export function readForm(form) {
  const out = {};
  for (const el of form.elements) {
    if (!el.name || el.disabled) continue;
    if (el.type === "checkbox") out[el.name] = el.checked;
    else if (el.type === "radio") { if (el.checked) out[el.name] = el.value; }
    else out[el.name] = el.value.trim();
  }
  return out;
}

export function fillForm(form, values) {
  for (const el of form.elements) {
    if (!el.name || !(el.name in values)) continue;
    const value = values[el.name];
    if (el.type === "checkbox") el.checked = Boolean(value);
    else if (el.type === "radio") el.checked = el.value === String(value);
    else el.value = value === null || value === undefined ? "" : String(value);
  }
}

export function button(label, props = {}) {
  return h("button", { type: "button", class: "btn", ...props }, label);
}

export function badge(text, tone = "neutral") {
  return h("span", { class: `badge badge-${tone}` }, text);
}

export function statusBadge(status) {
  const tones = { active: "ok", admitted: "info", discharged: "ok", cancelled: "danger", new: "warn", contacted: "info", booked: "ok", closed: "neutral" };
  return badge(status, tones[status] || "neutral");
}

export function table(columns, rows, { empty = "Nothing to show.", onRow, footer } = {}) {
  const body = h("tbody", null, rows.length
    ? rows.map((row) => {
      const tr = h("tr", onRow ? { class: "clickable", tabindex: "0" } : null, columns.map((col) => h("td", { class: col.cls || "" }, col.render ? col.render(row) : row[col.key])));
      if (onRow) {
        tr.addEventListener("click", (event) => { if (!event.target.closest("a, button, input, select, textarea")) onRow(row); });
        tr.addEventListener("keydown", (event) => { if (event.key === "Enter") onRow(row); });
      }
      return tr;
    })
    : h("tr", null, h("td", { colspan: columns.length, class: "empty" }, empty)));
  return h("div", { class: "table-wrap" },
    h("table", { class: "data" },
      h("thead", null, h("tr", null, columns.map((col) => h("th", { class: col.cls || "" }, col.label)))),
      body,
      footer ? h("tfoot", null, footer) : null
    )
  );
}

export function card(title, ...children) {
  return h("section", { class: "card" }, title ? h("h2", { class: "card-title" }, title) : null, ...children);
}

export function modal(title, content, { actions = [], wide = false } = {}) {
  const dialog = h("dialog", { class: `modal${wide ? " modal-wide" : ""}` },
    h("div", { class: "modal-head" }, h("h2", null, title), h("button", { type: "button", class: "icon-btn", "aria-label": "Close", onclick: () => dialog.close() }, "×")),
    h("div", { class: "modal-body" }, content),
    actions.length ? h("div", { class: "modal-actions" }, actions) : null
  );
  dialog.addEventListener("close", () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}

export function confirmDialog(title, message, { confirm = "Confirm", danger = false, reason = false } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const reasonInput = reason ? h("textarea", { name: "reason", rows: 3, required: true, placeholder: "Reason (required)" }) : null;
    const ok = button(confirm, { class: danger ? "btn btn-danger" : "btn" });
    const cancel = button("Go back", { class: "btn btn-secondary" });
    const dialog = modal(title, h("div", null, h("p", null, message), reasonInput ? field("Reason", reasonInput, { wide: true, required: true }) : null), { actions: [cancel, ok] });
    ok.addEventListener("click", () => {
      if (reasonInput && !reasonInput.value.trim()) { reasonInput.focus(); return; }
      done = true;
      dialog.close();
      resolve(reasonInput ? reasonInput.value.trim() : true);
    });
    cancel.addEventListener("click", () => dialog.close());
    dialog.addEventListener("close", () => { if (!done) resolve(false); });
  });
}

export async function busy(btn, task) {
  btn.disabled = true;
  btn.classList.add("is-busy");
  try {
    return await task();
  } finally {
    btn.disabled = false;
    btn.classList.remove("is-busy");
  }
}

export function debounce(fn, ms = 250) {
  let timer = 0;
  return (...args) => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => fn(...args), ms);
  };
}

export function pageHead(title, ...actions) {
  return h("div", { class: "page-head" }, h("h1", null, title), actions.length ? h("div", { class: "page-actions" }, actions) : null);
}

export function link(href, label, props = {}) {
  return h("a", { href, ...props }, label);
}
