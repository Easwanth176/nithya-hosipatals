const crypto = require("crypto");
const { promisify } = require("util");
const db = require("./db");
const { HttpError, parseCookies, isSecure } = require("./http");

const scrypt = promisify(crypto.scrypt);
const COOKIE = "nh_session";
const SESSION_HOURS = 12;
const MAX_FAILED = 5;
const LOCK_MINUTES = 15;
const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };
const TEMP_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";

async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
  return ["scrypt", SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString("base64"), key.toString("base64")].join("$");
}

async function verifyPassword(password, stored) {
  const [scheme, N, r, p, salt, hash] = String(stored).split("$");
  if (scheme !== "scrypt") return false;
  const expected = Buffer.from(hash, "base64");
  const key = await scrypt(password, Buffer.from(salt, "base64"), expected.length, { N: Number(N), r: Number(r), p: Number(p) });
  return crypto.timingSafeEqual(key, expected);
}

const DUMMY_HASH = "scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA==$" + Buffer.alloc(64).toString("base64");

function checkPasswordStrength(password, username) {
  if (typeof password !== "string" || password.length < 10) throw new HttpError(400, "Use a password of at least 10 characters.");
  if (password.length > 200) throw new HttpError(400, "That password is too long.");
  if (username && password.toLowerCase().includes(String(username).toLowerCase())) {
    throw new HttpError(400, "The password must not contain the username.");
  }
}

function tempPassword() {
  const bytes = crypto.randomBytes(12);
  const chars = [...bytes].map((b) => TEMP_ALPHABET[b % TEMP_ALPHABET.length]).join("");
  return `${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}`;
}

function hashToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function cookie(req, value, maxAgeSeconds) {
  const parts = [`${COOKIE}=${value}`, "Path=/", "HttpOnly", "SameSite=Strict", `Max-Age=${maxAgeSeconds}`];
  if (isSecure(req)) parts.push("Secure");
  return parts.join("; ");
}

async function login(req, res, username, password, ip) {
  const user = await db.one("select * from users where username = $1", [username]);
  if (!user || !user.active) {
    await verifyPassword(password, DUMMY_HASH);
    throw new HttpError(401, "Wrong username or password.");
  }
  if (user.locked_until && new Date(user.locked_until) > new Date()) {
    throw new HttpError(429, `Too many wrong attempts. Try again after ${LOCK_MINUTES} minutes or ask an admin to reset the password.`);
  }
  if (!(await verifyPassword(password, user.password_hash))) {
    await db.query(
      `update users set failed_attempts = failed_attempts + 1,
         locked_until = case when failed_attempts + 1 >= $2 then now() + make_interval(mins => $3) else locked_until end
       where id = $1`,
      [user.id, MAX_FAILED, LOCK_MINUTES]
    );
    throw new HttpError(401, "Wrong username or password.");
  }
  const token = crypto.randomBytes(32).toString("base64url");
  await db.query("delete from sessions where expires_at < now()");
  await db.query(
    `insert into sessions (token_hash, user_id, expires_at, ip, user_agent)
     values ($1, $2, now() + make_interval(hours => $3), $4, $5)`,
    [hashToken(token), user.id, SESSION_HOURS, ip, String(req.headers["user-agent"] || "").slice(0, 300)]
  );
  await db.query("update users set failed_attempts = 0, locked_until = null, last_login_at = now() where id = $1", [user.id]);
  res.setHeader("Set-Cookie", cookie(req, token, SESSION_HOURS * 3600));
  return publicUser(user);
}

async function logout(req, res) {
  const token = parseCookies(req.headers.cookie)[COOKIE];
  if (token) await db.query("delete from sessions where token_hash = $1", [hashToken(token)]);
  res.setHeader("Set-Cookie", cookie(req, "", 0));
}

async function currentUser(req) {
  const token = parseCookies(req.headers.cookie)[COOKIE];
  if (!token || token.length > 100) return null;
  const user = await db.one(
    `select u.* from sessions s join users u on u.id = s.user_id
     where s.token_hash = $1 and s.expires_at > now() and u.active`,
    [hashToken(token)]
  );
  return user ? { ...publicUser(user), session: hashToken(token) } : null;
}

function publicUser(user) {
  return {
    id: user.id,
    username: user.username,
    full_name: user.full_name,
    role: user.role,
    must_change_password: user.must_change_password
  };
}

module.exports = {
  hashPassword,
  verifyPassword,
  checkPasswordStrength,
  tempPassword,
  login,
  logout,
  currentUser,
  publicUser
};
