const db = require("../db");
const auth = require("../auth");
const v = require("../validate");
const { HttpError } = require("../http");
const { audit, rateLimit } = require("../common");

module.exports = [
  {
    method: "POST",
    path: "/auth/login",
    access: "public",
    async handler(ctx) {
      const body = await ctx.json();
      const username = v.text(body.username, "Username", { required: true, max: 60 }).toLowerCase();
      const password = typeof body.password === "string" ? body.password : "";
      if (!password) throw new HttpError(400, "Password is required.");
      await rateLimit(`login:${ctx.ip}`, 20, 15 * 60, "Too many sign-in attempts from this device. Wait 15 minutes.");
      const user = await auth.login(ctx.req, ctx.res, username, password, ctx.ip);
      await audit(db, user, "login", "user", user.id);
      return { user };
    }
  },
  {
    method: "POST",
    path: "/auth/logout",
    access: "staff",
    duringPasswordChange: true,
    async handler(ctx) {
      await auth.logout(ctx.req, ctx.res);
      return { ok: true };
    }
  },
  {
    method: "GET",
    path: "/auth/me",
    access: "staff",
    duringPasswordChange: true,
    async handler(ctx) {
      const { session, ...user } = ctx.user;
      return { user };
    }
  },
  {
    method: "POST",
    path: "/auth/password",
    access: "staff",
    duringPasswordChange: true,
    async handler(ctx) {
      const body = await ctx.json();
      const row = await db.one("select password_hash from users where id = $1", [ctx.user.id]);
      if (!(await auth.verifyPassword(String(body.current || ""), row.password_hash))) {
        throw new HttpError(400, "The current password is wrong.");
      }
      auth.checkPasswordStrength(body.next, ctx.user.username);
      if (body.next === body.current) throw new HttpError(400, "Choose a password different from the current one.");
      await db.query("update users set password_hash = $2, must_change_password = false where id = $1", [ctx.user.id, await auth.hashPassword(body.next)]);
      await db.query("delete from sessions where user_id = $1 and token_hash <> $2", [ctx.user.id, ctx.user.session]);
      await audit(db, ctx.user, "change_password", "user", ctx.user.id);
      return { ok: true };
    }
  }
];
