const { HttpError } = require("./http");

function fail(message) {
  throw new HttpError(400, message);
}

function text(value, label, { max = 200, required = false, min = 0 } = {}) {
  const out = value === undefined || value === null ? "" : String(value).trim();
  if (required && !out) fail(`${label} is required.`);
  if (out && out.length < min) fail(`${label} must be at least ${min} characters.`);
  if (out.length > max) fail(`${label} must be ${max} characters or fewer.`);
  return out;
}

function oneOf(value, label, options, { required = false, fallback = "" } = {}) {
  const out = value === undefined || value === null || value === "" ? fallback : String(value);
  if (!out && !required) return out;
  if (!options.includes(out)) fail(`${label} must be one of: ${options.join(", ")}.`);
  return out;
}

function int(value, label, { min = 0, max = 2147483647, required = false } = {}) {
  if (value === undefined || value === null || value === "") {
    if (required) fail(`${label} is required.`);
    return null;
  }
  const out = Number(value);
  if (!Number.isInteger(out) || out < min || out > max) fail(`${label} must be a whole number between ${min} and ${max}.`);
  return out;
}

function id(value, label, options = {}) {
  return int(value, label, { min: 1, ...options });
}

function decimal(value, label, { min = 0, max = 10000000, required = false } = {}) {
  if (value === undefined || value === null || value === "") {
    if (required) fail(`${label} is required.`);
    return null;
  }
  const out = Number(value);
  if (!Number.isFinite(out) || out < min || out > max) fail(`${label} must be a number between ${min} and ${max}.`);
  return Math.round(out * 100) / 100;
}

function date(value, label, { required = false } = {}) {
  if (value === undefined || value === null || value === "") {
    if (required) fail(`${label} is required.`);
    return null;
  }
  const out = String(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(out) || Number.isNaN(Date.parse(`${out}T00:00:00Z`))) fail(`${label} must be a date (YYYY-MM-DD).`);
  return out;
}

function timestamp(value, label, { required = false } = {}) {
  if (value === undefined || value === null || value === "") {
    if (required) fail(`${label} is required.`);
    return null;
  }
  const parsed = new Date(String(value));
  if (Number.isNaN(parsed.getTime())) fail(`${label} must be a date and time.`);
  return parsed.toISOString();
}

function mobile(value, label, { required = false } = {}) {
  const digits = String(value || "").replace(/\D/g, "").replace(/^(91|0)(?=\d{10}$)/, "");
  if (!digits) {
    if (required) fail(`${label} is required.`);
    return "";
  }
  if (digits.length !== 10) fail(`${label} must have 10 digits.`);
  return digits;
}

function bool(value) {
  return value === true || value === "true";
}

module.exports = { fail, text, oneOf, int, id, decimal, date, timestamp, mobile, bool };
