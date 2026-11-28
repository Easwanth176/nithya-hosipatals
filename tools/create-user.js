require("./env");
const db = require("../lib/db");
const auth = require("../lib/auth");

const [username, role = "admin", ...nameParts] = process.argv.slice(2);
const fullName = nameParts.join(" ") || username;

if (!username || !["admin", "receptionist"].includes(role)) {
  console.error("Usage: node tools/create-user.js <username> [admin|receptionist] [Full name]");
  process.exit(1);
}

(async () => {
  const password = auth.tempPassword();
  const user = await db.one(
    `insert into users (username, full_name, role, password_hash) values ($1, $2, $3, $4)
     on conflict (username) do update set password_hash = excluded.password_hash, must_change_password = true,
       failed_attempts = 0, locked_until = null, active = true
     returning id, username, role`,
    [username.toLowerCase(), fullName, role, await auth.hashPassword(password)]
  );
  await db.query("delete from sessions where user_id = $1", [user.id]);
  console.log(`User ${user.username} (${user.role}) is ready.`);
  console.log(`Temporary password: ${password}`);
  console.log("It must be changed at first sign-in.");
  await db.end();
})().catch(async (err) => {
  console.error(err.message);
  await db.end();
  process.exit(1);
});
