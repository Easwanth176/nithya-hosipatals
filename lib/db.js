const { Pool, types } = require("@neondatabase/serverless");

types.setTypeParser(20, (value) => Number(value));
types.setTypeParser(1700, (value) => Number(value));
types.setTypeParser(1082, (value) => value);

let pool = null;

function getPool() {
  if (!pool) {
    if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
    pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 5, idleTimeoutMillis: 10000 });
    pool.on("error", () => { pool = null; });
  }
  return pool;
}

function wrap(runner) {
  const query = async (text, params = []) => (await runner.query(text, params)).rows;
  const one = async (text, params = []) => (await query(text, params))[0] || null;
  return { query, one };
}

const db = wrap({ query: (text, params) => getPool().query(text, params) });

async function tx(fn) {
  const client = await getPool().connect();
  try {
    await client.query("begin");
    const result = await fn(wrap(client));
    await client.query("commit");
    return result;
  } catch (err) {
    await client.query("rollback").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function end() {
  if (pool) await pool.end();
  pool = null;
}

module.exports = { ...db, tx, end };
