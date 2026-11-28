const { HttpError, REPLY, send, readJson, clientIp } = require("../lib/http");
const { currentUser } = require("../lib/auth");

const routes = [
  ...require("../lib/routes/auth"),
  ...require("../lib/routes/public"),
  ...require("../lib/routes/patients"),
  ...require("../lib/routes/op"),
  ...require("../lib/routes/ipd"),
  ...require("../lib/routes/payments"),
  ...require("../lib/routes/masters"),
  ...require("../lib/routes/users"),
  ...require("../lib/routes/images"),
  ...require("../lib/routes/requests"),
  ...require("../lib/routes/reports")
].map((route) => ({ ...route, parts: route.path.split("/").filter(Boolean) }));

function match(route, parts) {
  if (route.parts.length !== parts.length) return null;
  const params = {};
  for (let i = 0; i < parts.length; i++) {
    const expected = route.parts[i];
    if (expected.startsWith(":")) params[expected.slice(1)] = parts[i];
    else if (expected !== parts[i]) return null;
  }
  return params;
}

function requestPath(url) {
  const rewritten = url.searchParams.get("__p");
  url.searchParams.delete("__p");
  const raw = rewritten !== null ? rewritten : url.pathname.replace(/^\/api(?=\/|$)/, "");
  return raw.split("/").filter(Boolean);
}

function checkOrigin(req) {
  const origin = req.headers.origin;
  if (origin) {
    let host = "";
    try { host = new URL(origin).host; } catch (err) { /* treated as mismatch */ }
    if (host !== req.headers.host) throw new HttpError(403, "Cross-site requests are not allowed.");
  }
}

function databaseError(err) {
  if (err.code === "23505") return new HttpError(409, "A record with these details already exists.");
  if (err.code === "23503") return new HttpError(409, "This record is linked to other records and cannot be changed this way.");
  if (err.code === "23514") return new HttpError(400, "One of the values is not allowed.");
  if (err.code === "22P02" || err.code === "22007" || err.code === "22008") return new HttpError(400, "One of the values has the wrong format.");
  return null;
}

module.exports = async function handler(req, res) {
  const url = new URL(req.url, "http://localhost");
  const parts = requestPath(url);
  const method = req.method === "HEAD" ? "GET" : req.method;
  try {
    let found = null;
    let pathMatched = false;
    for (const route of routes) {
      const params = match(route, parts);
      if (!params) continue;
      pathMatched = true;
      if (route.method === method) {
        found = { route, params };
        break;
      }
    }
    if (!found) throw new HttpError(pathMatched ? 405 : 404, pathMatched ? "Method not allowed." : "Not found.");

    const { route, params } = found;
    if (method !== "GET") {
      checkOrigin(req);
      if (route.access !== "public" && req.headers["x-nithya"] !== "1") throw new HttpError(403, "Missing request header.");
    }

    let user = null;
    if (route.access !== "public") {
      user = await currentUser(req);
      if (!user) throw new HttpError(401, "Please sign in again.", "signed_out");
      if (user.must_change_password && !route.duringPasswordChange) {
        throw new HttpError(403, "Change your temporary password first.", "password_change_required");
      }
      if (route.access === "admin" && user.role !== "admin") throw new HttpError(403, "Only an admin can do this.");
    }

    const ctx = {
      req,
      res,
      user,
      params,
      query: url.searchParams,
      ip: clientIp(req),
      json: () => readJson(req)
    };
    const result = await route.handler(ctx);
    if (res.writableEnded) return;
    if (result && result[REPLY]) send(res, result.status, result.body, result.headers);
    else send(res, 200, result ?? { ok: true });
  } catch (raw) {
    const err = raw instanceof HttpError ? raw : databaseError(raw);
    if (err) {
      send(res, err.status, { error: err.message, code: err.code || undefined });
      return;
    }
    console.error(raw);
    send(res, 500, { error: "Something went wrong on the server. Please try again." });
  }
};
