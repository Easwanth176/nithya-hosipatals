const db = require("../db");
const v = require("../validate");
const { HttpError } = require("../http");
const { audit } = require("../common");

const TODAY = "(now() at time zone 'Asia/Kolkata')::date";
const IST_DAY = (column) => `(${column} at time zone 'Asia/Kolkata')::date`;

const HOSPITAL_DEFAULTS = {
  hospital_name: "Nithya Hospital",
  hospital_address: "CXVW+VCC, Gudivada Bypass Rd, Teacher Colony, Satyanarayana Puram, Gudivada, Andhra Pradesh 521301",
  hospital_phone: "+91 94927 35797",
  receipt_footer: "Thank you. Please keep this receipt for your next visit."
};

const SEQUENCES = {
  next_patient_no: { seq: "patient_no_seq", table: "patients", column: "patient_no", label: "Patient ID" },
  next_ip_no: { seq: "ip_no_seq", table: "admissions", column: "ip_no", label: "IP number" },
  next_receipt_no: { seq: "receipt_no_seq", table: "payments", column: "receipt_no", label: "Receipt number" }
};

async function nextValue(name) {
  const row = await db.one(`select last_value, is_called from ${SEQUENCES[name].seq}`);
  return row.is_called ? row.last_value + 1 : row.last_value;
}

async function settings() {
  const rows = await db.query("select key, value from settings");
  const out = { ...HOSPITAL_DEFAULTS };
  for (const row of rows) if (row.key in HOSPITAL_DEFAULTS) out[row.key] = row.value;
  return out;
}

module.exports = [
  {
    method: "GET",
    path: "/dashboard",
    access: "staff",
    async handler() {
      const stats = await db.one(
        `select
           (select count(*) from op_visits where visit_day = ${TODAY} and status = 'active') as op_today,
           (select count(*) from op_visits o where visit_day = ${TODAY} and status = 'active'
              and not exists (select 1 from op_visits e where e.patient_id = o.patient_id and e.id < o.id)) as new_patients_today,
           (select count(*) from admissions where status = 'admitted') as admitted,
           (select count(*) from beds where active) as beds,
           (select count(*) from consultation_requests where status = 'new') as new_requests,
           (select coalesce(sum(case when kind = 'refund' then -amount else amount end), 0) from payments
              where cancelled_at is null and ${IST_DAY("received_at")} = ${TODAY}) as collected_today`
      );
      const recent = await db.query(
        `select o.id, o.reg_seq, o.visited_at, o.kind, p.id as patient_id, p.patient_no, p.title, p.first_name, p.surname, d.name as doctor_name
         from op_visits o join patients p on p.id = o.patient_id join doctors d on d.id = o.doctor_id
         where o.visit_day = ${TODAY} and o.status = 'active' order by o.visited_at desc limit 8`
      );
      return { stats, recent };
    }
  },
  {
    method: "GET",
    path: "/reports/collection",
    access: "staff",
    async handler(ctx) {
      const from = v.date(ctx.query.get("from"), "From date");
      const to = v.date(ctx.query.get("to"), "To date");
      const params = [from, to];
      const range = `${IST_DAY("pay.received_at")} between coalesce($1::date, ${TODAY}) and coalesce($2::date, ${TODAY})`;
      const [byMode, byKind, receipts] = await Promise.all([
        db.query(
          `select mode, sum(case when kind = 'refund' then -amount else amount end) as total, count(*) as n
           from payments pay where cancelled_at is null and ${range} group by mode order by mode`,
          params
        ),
        db.query(
          `select kind, sum(amount) as total, count(*) as n
           from payments pay where cancelled_at is null and ${range} group by kind order by kind`,
          params
        ),
        db.query(
          `select pay.id, pay.receipt_no, pay.kind, pay.amount, pay.mode, pay.reference, pay.received_at, pay.cancelled_at,
                  p.id as patient_id, p.patient_no, p.title, p.first_name, p.surname, u.full_name as received_by
           from payments pay join patients p on p.id = pay.patient_id left join users u on u.id = pay.created_by
           where ${range} order by pay.received_at desc limit 1000`,
          params
        )
      ]);
      return { by_mode: byMode, by_kind: byKind, receipts };
    }
  },
  {
    method: "GET",
    path: "/audit",
    access: "admin",
    async handler(ctx) {
      const before = v.int(ctx.query.get("before"), "Before", { min: 1, max: Number.MAX_SAFE_INTEGER });
      const rows = await db.query(
        `select l.*, u.full_name, u.username from audit_log l left join users u on u.id = l.user_id
         where ($1::bigint is null or l.id < $1) order by l.id desc limit 100`,
        [before]
      );
      return { entries: rows };
    }
  },
  {
    method: "GET",
    path: "/settings",
    access: "staff",
    async handler(ctx) {
      const out = { hospital: await settings() };
      if (ctx.user.role === "admin") {
        out.numbering = {};
        for (const name of Object.keys(SEQUENCES)) out.numbering[name] = await nextValue(name);
      }
      return out;
    }
  },
  {
    method: "PUT",
    path: "/settings",
    access: "admin",
    async handler(ctx) {
      const body = await ctx.json();
      const hospital = body.hospital || {};
      for (const key of Object.keys(HOSPITAL_DEFAULTS)) {
        const value = v.text(hospital[key], key.replace(/_/g, " "), { required: key !== "receipt_footer", max: 300 });
        await db.query("insert into settings (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value", [key, value]);
      }
      const numbering = body.numbering || {};
      const changed = [];
      for (const [name, spec] of Object.entries(SEQUENCES)) {
        if (numbering[name] === undefined || numbering[name] === null || numbering[name] === "") continue;
        const wanted = v.int(numbering[name], spec.label, { min: 1, max: 999999999 });
        const current = await nextValue(name);
        if (wanted === current) continue;
        const max = await db.one(`select coalesce(max(${spec.column}), 0) as n from ${spec.table}`);
        if (wanted <= max.n) throw new HttpError(400, `${spec.label} must be higher than ${max.n}, the highest one already used.`);
        await db.query(`select setval('${spec.seq}', $1, false)`, [wanted]);
        changed.push(`${spec.label} ${current} to ${wanted}`);
      }
      await audit(db, ctx.user, "update", "settings", "", changed.join(", ") || "hospital details");
      return module.exports.find((r) => r.method === "GET" && r.path === "/settings").handler(ctx);
    }
  }
];
