require("./env");
const fs = require("fs");
const path = require("path");
const db = require("../lib/db");

(async () => {
  const sql = fs.readFileSync(path.join(__dirname, "..", "db", "schema.sql"), "utf8");
  await db.query(sql);
  const tables = await db.query("select table_name from information_schema.tables where table_schema = 'public' order by table_name");
  console.log(`Schema applied. Tables: ${tables.map((t) => t.table_name).join(", ")}`);
  await db.end();
})().catch(async (err) => {
  console.error(err.message);
  await db.end();
  process.exit(1);
});
