const db = require("./db");
const { HttpError } = require("./http");

async function audit(runner, user, action, entity, entityId, detail = "") {
  await runner.query(
    "insert into audit_log (user_id, action, entity, entity_id, detail) values ($1, $2, $3, $4, $5)",
    [user ? user.id : null, action, entity, String(entityId ?? ""), String(detail).slice(0, 500)]
  );
}

async function rateLimit(key, max, windowSeconds, message = "Too many requests. Please wait a few minutes and try again.") {
  const row = await db.one(
    `insert into rate_limits (key, count, window_start) values ($1, 1, now())
     on conflict (key) do update set
       count = case when rate_limits.window_start < now() - make_interval(secs => $2) then 1 else rate_limits.count + 1 end,
       window_start = case when rate_limits.window_start < now() - make_interval(secs => $2) then now() else rate_limits.window_start end
     returning count`,
    [key, windowSeconds]
  );
  if (row.count > max) throw new HttpError(429, message);
}

const format = {
  patient: (n) => `PAT/${n}`,
  op: (n) => `OPD/${String(n).padStart(5, "0")}`,
  ip: (n) => `IP/${String(n).padStart(5, "0")}`,
  receipt: (n) => `R/${String(n).padStart(6, "0")}`
};

function notFound(what) {
  return new HttpError(404, `${what} not found.`);
}

module.exports = { audit, rateLimit, format, notFound };
