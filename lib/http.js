class HttpError extends Error {
  constructor(status, message, code = "") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const REPLY = Symbol("reply");

function reply(status, body, headers = {}) {
  return { [REPLY]: true, status, body, headers };
}

function send(res, status, data, headers = {}) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  for (const [name, value] of Object.entries(headers)) res.setHeader(name, value);
  res.end(JSON.stringify(data));
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new HttpError(413, "The upload is too large."));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

async function readJson(req) {
  const type = String(req.headers["content-type"] || "");
  if (!type.startsWith("application/json")) throw new HttpError(415, "Send the request as JSON.");
  const buffer = await readBody(req, 200 * 1024);
  if (!buffer.length) return {};
  try {
    const value = JSON.parse(buffer.toString("utf8"));
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("not an object");
    return value;
  } catch (err) {
    throw new HttpError(400, "The request body is not valid JSON.");
  }
}

function parseCookies(header) {
  const out = {};
  for (const part of String(header || "").split(";")) {
    const at = part.indexOf("=");
    if (at < 1) continue;
    const name = part.slice(0, at).trim();
    try { out[name] = decodeURIComponent(part.slice(at + 1).trim()); } catch (err) { /* ignore malformed cookie */ }
  }
  return out;
}

function clientIp(req) {
  const forwarded = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
  return forwarded || req.socket?.remoteAddress || "";
}

function isSecure(req) {
  const host = String(req.headers.host || "");
  return !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host);
}

module.exports = { HttpError, REPLY, reply, send, readBody, readJson, parseCookies, clientIp, isSecure };
