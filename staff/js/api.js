const listeners = new Set();

export function onAuthProblem(fn) {
  listeners.add(fn);
}

export async function api(path, { method = "GET", body, raw, contentType } = {}) {
  const headers = { "X-Nithya": "1" };
  const options = { method, headers, credentials: "same-origin" };
  if (raw !== undefined) {
    headers["Content-Type"] = contentType;
    options.body = raw;
  } else if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(`/api${path}`, options);
  } catch (err) {
    throw new Error("Cannot reach the server. Check the internet connection and try again.");
  }
  let data = null;
  try { data = await res.json(); } catch (err) { /* empty or non-JSON body */ }
  if (!res.ok) {
    const error = new Error((data && data.error) || `The server answered ${res.status}.`);
    error.status = res.status;
    error.code = data && data.code;
    if (res.status === 401 || error.code === "password_change_required") listeners.forEach((fn) => fn(error));
    throw error;
  }
  return data;
}

export const get = (path) => api(path);
export const post = (path, body = {}) => api(path, { method: "POST", body });
export const put = (path, body = {}) => api(path, { method: "PUT", body });
export const del = (path) => api(path, { method: "DELETE" });

let mastersCache = null;

export async function masters(refresh = false) {
  if (!mastersCache || refresh) mastersCache = await get("/masters");
  return mastersCache;
}

let settingsCache = null;

export async function hospital(refresh = false) {
  if (!settingsCache || refresh) settingsCache = (await get("/settings")).hospital;
  return settingsCache;
}
