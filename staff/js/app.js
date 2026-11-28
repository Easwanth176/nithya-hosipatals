import { h, clear, field, input, button, busy, toast, showError, readForm } from "./ui.js";
import { get, post, onAuthProblem } from "./api.js";
import { dashboardView } from "./views/dashboard.js";
import { opRegisterView, opListView, opVisitView } from "./views/op.js";
import { patientListView, patientView } from "./views/patients.js";
import { ipdListView, admitView, admissionView } from "./views/ipd.js";
import { printView } from "./views/print.js";
import { requestsView } from "./views/requests.js";
import { websiteView } from "./views/website.js";
import { reportsView } from "./views/reports.js";
import { usersView, mastersView, settingsView, auditView } from "./views/admin.js";

const root = document.querySelector("#app");
export const session = { user: null, cleanup: [] };

const NAV = [
  { href: "#/", label: "Dashboard" },
  { href: "#/op/new", label: "OP registration", key: "F2" },
  { href: "#/op", label: "OP visits" },
  { href: "#/patients", label: "Patients" },
  { href: "#/ipd", label: "In-patients (IPD)" },
  { href: "#/requests", label: "Web requests" },
  { href: "#/website", label: "Website photos" },
  { href: "#/reports", label: "Collection report" },
  { section: "Admin", admin: true },
  { href: "#/admin/users", label: "Staff logins", admin: true },
  { href: "#/admin/masters", label: "Doctors, fees & beds", admin: true },
  { href: "#/admin/settings", label: "Hospital settings", admin: true },
  { href: "#/admin/audit", label: "Activity log", admin: true }
];

const ROUTES = [
  ["/", dashboardView],
  ["/op/new", opRegisterView],
  ["/op", opListView],
  ["/op/:id", opVisitView],
  ["/patients", patientListView],
  ["/patients/:id", patientView],
  ["/ipd", ipdListView],
  ["/ipd/new", admitView],
  ["/ipd/:id", admissionView],
  ["/requests", requestsView],
  ["/website", websiteView],
  ["/reports", reportsView],
  ["/admin/users", usersView, "admin"],
  ["/admin/masters", mastersView, "admin"],
  ["/admin/settings", settingsView, "admin"],
  ["/admin/audit", auditView, "admin"],
  ["/account", accountView],
  ["/print/:kind/:id", printView, "print"]
].map(([path, view, flag]) => ({ parts: path.split("/").filter(Boolean), view, flag }));

function parseHash() {
  const raw = location.hash.replace(/^#/, "") || "/";
  const [path, search = ""] = raw.split("?");
  return { parts: path.split("/").filter(Boolean), query: new URLSearchParams(search) };
}

function findRoute(parts) {
  for (const route of ROUTES) {
    if (route.parts.length !== parts.length) continue;
    const params = {};
    let ok = true;
    route.parts.forEach((part, i) => {
      if (part.startsWith(":")) params[part.slice(1)] = decodeURIComponent(parts[i]);
      else if (part !== parts[i]) ok = false;
    });
    if (ok) return { route, params };
  }
  return null;
}

export function navigate(hash) {
  if (location.hash === hash) render();
  else location.hash = hash;
}

function runCleanup() {
  session.cleanup.forEach((fn) => { try { fn(); } catch (err) { /* view already gone */ } });
  session.cleanup = [];
}

export function onLeave(fn) {
  session.cleanup.push(fn);
}

function shell(main, activeHref) {
  const isAdmin = session.user.role === "admin";
  const nav = h("nav", { class: "side-nav", "aria-label": "Portal" },
    NAV.filter((item) => !item.admin || isAdmin).map((item) => item.section
      ? h("p", { class: "nav-section" }, item.section)
      : h("a", { href: item.href, "aria-current": item.href === activeHref ? "page" : null },
        item.label, item.key ? h("kbd", null, item.key) : null, item.href === "#/requests" ? h("span", { class: "nav-count", id: "request-count", hidden: true }) : null))
  );
  const signOut = button("Sign out", { class: "btn btn-secondary btn-small", onclick: logout });
  return h("div", { class: "app" },
    h("aside", { class: "sidebar" },
      h("a", { class: "brand", href: "#/" }, h("img", { src: "/logo/nithya-logo-180.webp", alt: "", width: 44, height: 44 }), h("span", null, "Nithya Hospital", h("small", null, "Staff portal"))),
      nav,
      h("div", { class: "side-foot" },
        h("a", { href: "#/account", class: "me" }, h("strong", null, session.user.full_name), h("span", { class: `role role-${session.user.role}` }, session.user.role)),
        signOut,
        h("a", { href: "/", target: "_blank", rel: "noopener", class: "site-link" }, "Open the website ↗")
      )
    ),
    h("main", { class: "main", id: "main", tabindex: "-1" }, main)
  );
}

function activeNav(parts) {
  const path = `#/${parts.join("/")}`;
  const exact = NAV.find((item) => item.href === path);
  if (exact) return exact.href;
  const prefix = NAV.filter((item) => item.href && item.href !== "#/" && path.startsWith(`${item.href}/`)).sort((a, b) => b.href.length - a.href.length)[0];
  return prefix ? prefix.href : "";
}

async function render() {
  runCleanup();
  const { parts, query } = parseHash();
  if (!session.user) {
    clear(root, loginView());
    return;
  }
  if (session.user.must_change_password && parts.join("/") !== "account") {
    location.replace("#/account");
    return;
  }
  const found = findRoute(parts);
  if (!found) {
    clear(root, shell(h("div", { class: "card" }, h("h1", null, "Page not found"), h("a", { href: "#/" }, "Go to the dashboard")), ""));
    return;
  }
  const { route, params } = found;
  if (route.flag === "admin" && session.user.role !== "admin") {
    clear(root, shell(h("div", { class: "card" }, h("h1", null, "Admins only"), h("p", null, "Your login does not have access to this page.")), ""));
    return;
  }
  const holder = h("div", { class: "view is-loading" }, h("p", { class: "loading" }, "Loading…"));
  if (route.flag === "print") clear(root, holder);
  else clear(root, shell(holder, activeNav(parts)));
  try {
    const content = await route.view({ params, query, user: session.user });
    clear(holder, content);
    holder.classList.remove("is-loading");
    const focusTarget = holder.querySelector("[autofocus]");
    if (focusTarget) focusTarget.focus();
    else if (route.flag !== "print") document.querySelector("#main")?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  } catch (err) {
    if (err.status === 401) return;
    clear(holder, h("div", { class: "card error-card" }, h("h1", null, "Could not open this page"), h("p", null, err.message), button("Try again", { onclick: render })));
    holder.classList.remove("is-loading");
  }
  refreshRequestCount();
}

async function refreshRequestCount() {
  const badge = document.querySelector("#request-count");
  if (!badge || session.user.must_change_password) return;
  try {
    const { stats } = await get("/dashboard");
    badge.textContent = stats.new_requests;
    badge.hidden = !stats.new_requests;
  } catch (err) { /* badge is optional */ }
}

function loginView() {
  const error = h("p", { class: "form-error", role: "alert", hidden: true });
  const submit = h("button", { type: "submit", class: "btn btn-block" }, "Sign in");
  const form = h("form", { class: "login-form", novalidate: true },
    h("img", { src: "/logo/nithya-logo-240.png", alt: "Nithya Hospital", width: 120, height: 97, class: "login-logo" }),
    h("h1", null, "Staff sign in"),
    field("Username", input("username", { autocomplete: "username", required: true, autofocus: true, autocapitalize: "none", spellcheck: "false" })),
    field("Password", input("password", { type: "password", autocomplete: "current-password", required: true })),
    error,
    submit,
    h("p", { class: "fine" }, "Forgot your password? Ask the hospital admin to reset it.")
  );
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const values = readForm(form);
    if (!values.username || !values.password) {
      error.textContent = "Enter your username and password.";
      error.hidden = false;
      return;
    }
    error.hidden = true;
    await busy(submit, async () => {
      try {
        const { user } = await post("/auth/login", values);
        session.user = user;
        if (!location.hash || location.hash === "#/login") location.hash = "#/";
        render();
      } catch (err) {
        error.textContent = err.message;
        error.hidden = false;
      }
    });
  });
  setTimeout(() => form.querySelector("[name=username]").focus(), 0);
  return h("div", { class: "login-page" }, form);
}

async function accountView() {
  const forced = session.user.must_change_password;
  const submit = h("button", { type: "submit", class: "btn" }, "Change password");
  const form = h("form", { class: "card narrow", novalidate: true },
    h("h1", null, forced ? "Choose your own password" : "My account"),
    forced ? h("p", { class: "notice" }, "You signed in with a temporary password. Choose a new one to continue.") : h("p", null, `${session.user.full_name} · ${session.user.username} · ${session.user.role}`),
    field("Current password", input("current", { type: "password", autocomplete: "current-password", required: true, autofocus: true })),
    field("New password", input("next", { type: "password", autocomplete: "new-password", required: true, minlength: 10 }), { hint: "At least 10 characters. A short sentence is easy to remember and hard to guess." }),
    field("Repeat the new password", input("repeat", { type: "password", autocomplete: "new-password", required: true })),
    h("div", { class: "form-actions" }, submit)
  );
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const values = readForm(form);
    if (values.next !== values.repeat) {
      showError(new Error("The two new passwords do not match."));
      return;
    }
    await busy(submit, async () => {
      try {
        await post("/auth/password", { current: values.current, next: values.next });
        session.user.must_change_password = false;
        toast("Password changed.");
        navigate("#/");
      } catch (err) {
        showError(err);
      }
    });
  });
  return form;
}

async function logout() {
  try { await post("/auth/logout"); } catch (err) { /* signing out anyway */ }
  session.user = null;
  location.hash = "#/";
  render();
}

onAuthProblem((err) => {
  if (err.status === 401 && session.user) {
    session.user = null;
    toast("Your session ended. Please sign in again.", { type: "error" });
    render();
  } else if (err.code === "password_change_required" && session.user) {
    session.user.must_change_password = true;
    location.hash = "#/account";
  }
});

document.addEventListener("keydown", (event) => {
  if (event.key === "F2" && session.user && !session.user.must_change_password) {
    event.preventDefault();
    navigate("#/op/new");
  }
});

window.addEventListener("hashchange", render);

(async () => {
  try {
    const { user } = await get("/auth/me");
    session.user = user;
  } catch (err) {
    session.user = null;
  }
  root.classList.remove("booting");
  render();
})();
