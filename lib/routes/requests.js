const db = require("../db");
const v = require("../validate");
const { audit, notFound } = require("../common");

const STATUSES = ["new", "contacted", "booked", "closed"];

module.exports = [
  {
    method: "GET",
    path: "/requests",
    access: "staff",
    async handler(ctx) {
      const status = v.oneOf(ctx.query.get("status"), "Status", [...STATUSES, "open", "all"], { fallback: "open" });
      await db.query("delete from consultation_requests where status <> 'new' and created_at < now() - interval '180 days'");
      const where = status === "all" ? "" : status === "open" ? "where r.status <> 'closed'" : "where r.status = $1";
      const rows = await db.query(
        `select r.*, u.full_name as handled_by_name, p.patient_no
         from consultation_requests r left join users u on u.id = r.handled_by left join patients p on p.id = r.patient_id
         ${where} order by (r.status = 'new') desc, r.created_at desc limit 300`,
        where.includes("$1") ? [status] : []
      );
      return { requests: rows };
    }
  },
  {
    method: "PUT",
    path: "/requests/:id",
    access: "staff",
    async handler(ctx) {
      const id = v.id(ctx.params.id, "Request");
      const body = await ctx.json();
      const status = v.oneOf(body.status, "Status", STATUSES, { required: true });
      const request = await db.one(
        `update consultation_requests set status = $2, staff_note = $3, patient_id = $4, handled_by = $5, handled_at = now()
         where id = $1 returning *`,
        [id, status, v.text(body.staff_note, "Staff note", { max: 1000 }), v.id(body.patient_id, "Patient"), ctx.user.id]
      );
      if (!request) throw notFound("Request");
      await audit(db, ctx.user, "update", "consultation_request", id, status);
      return { request };
    }
  }
];
