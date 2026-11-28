const db = require("../db");
const v = require("../validate");
const auth = require("../auth");
const { HttpError } = require("../http");
const { audit, notFound } = require("../common");

const ROLES = ["admin", "receptionist"];

async function activeAdmins(runner, exceptId) {
  const row = await runner.one("select count(*) as n from users where role = 'admin' and active and id <> $1", [exceptId]);
  return row.n;
}

module.exports = [
  {
    method: "GET",
    path: "/users",
    access: "admin",
    async handler() {
      const users = await db.query(
        `select id, username, full_name, role, active, must_change_password, last_login_at, created_at,
                (locked_until is not null and locked_until > now()) as locked
         from users order by active desc, full_name`
      );
      return { users };
    }
  },
  {
    method: "POST",
    path: "/users",
    access: "admin",
    async handler(ctx) {
      const body = await ctx.json();
      const username = v.text(body.username, "Username", { required: true, min: 3, max: 40 }).toLowerCase();
      if (!/^[a-z0-9._-]+$/.test(username)) v.fail("Usernames may use only letters, numbers, dot, dash and underscore.");
      const fullName = v.text(body.full_name, "Full name", { required: true, max: 100 });
      const role = v.oneOf(body.role, "Role", ROLES, { required: true });
      const password = auth.tempPassword();
      const user = await db.one(
        `insert into users (username, full_name, role, password_hash) values ($1, $2, $3, $4)
         returning id, username, full_name, role, active`,
        [username, fullName, role, await auth.hashPassword(password)]
      );
      await audit(db, ctx.user, "create", "user", user.id, `${username} as ${role}`);
      return { user, temporary_password: password };
    }
  },
  {
    method: "PUT",
    path: "/users/:id",
    access: "admin",
    async handler(ctx) {
      const id = v.id(ctx.params.id, "User");
      const body = await ctx.json();
      const fullName = v.text(body.full_name, "Full name", { required: true, max: 100 });
      const role = v.oneOf(body.role, "Role", ROLES, { required: true });
      const active = v.bool(body.active);
      const user = await db.tx(async (t) => {
        const current = await t.one("select * from users where id = $1 for update", [id]);
        if (!current) throw notFound("User");
        if (id === ctx.user.id && (!active || role !== "admin")) throw new HttpError(400, "You cannot remove your own admin access. Ask another admin.");
        if (current.role === "admin" && (role !== "admin" || !active) && (await activeAdmins(t, id)) === 0) {
          throw new HttpError(400, "Keep at least one active admin.");
        }
        const row = await t.one(
          "update users set full_name = $2, role = $3, active = $4 where id = $1 returning id, username, full_name, role, active",
          [id, fullName, role, active]
        );
        if (!active || role !== current.role) await t.query("delete from sessions where user_id = $1", [id]);
        await audit(t, ctx.user, "update", "user", id, `${current.username}: role ${role}, ${active ? "active" : "disabled"}`);
        return row;
      });
      return { user };
    }
  },
  {
    method: "POST",
    path: "/users/:id/reset-password",
    access: "admin",
    async handler(ctx) {
      const id = v.id(ctx.params.id, "User");
      const password = auth.tempPassword();
      const user = await db.one(
        `update users set password_hash = $2, must_change_password = true, failed_attempts = 0, locked_until = null
         where id = $1 returning username`,
        [id, await auth.hashPassword(password)]
      );
      if (!user) throw notFound("User");
      await db.query("delete from sessions where user_id = $1", [id]);
      await audit(db, ctx.user, "reset_password", "user", id, user.username);
      return { temporary_password: password };
    }
  }
];
