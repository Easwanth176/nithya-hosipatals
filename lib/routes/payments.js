const db = require("../db");
const v = require("../validate");
const { HttpError } = require("../http");
const { audit, notFound, format } = require("../common");

module.exports = [
  {
    method: "GET",
    path: "/payments/:id",
    access: "staff",
    async handler(ctx) {
      const id = v.id(ctx.params.id, "Receipt");
      const payment = await db.one(
        `select pay.*, u.full_name as received_by, cu.full_name as cancelled_by_name
         from payments pay left join users u on u.id = pay.created_by left join users cu on cu.id = pay.cancelled_by
         where pay.id = $1`,
        [id]
      );
      if (!payment) throw notFound("Receipt");
      const patient = await db.one("select * from patients where id = $1", [payment.patient_id]);
      let visit = null;
      let items = [];
      let admission = null;
      if (payment.op_visit_id) {
        visit = await db.one(
          `select o.*, d.name as doctor_name, d.qualification as doctor_qualification, dep.name as department_name
           from op_visits o join doctors d on d.id = o.doctor_id left join departments dep on dep.id = o.department_id
           where o.id = $1`,
          [payment.op_visit_id]
        );
        items = await db.query("select * from bill_items where op_visit_id = $1 order by id", [payment.op_visit_id]);
      }
      if (payment.admission_id) {
        admission = await db.one(
          `select a.id, a.ip_no, a.admitted_at, a.discharged_at, d.name as doctor_name, b.ward, b.bed_no
           from admissions a join doctors d on d.id = a.doctor_id join beds b on b.id = a.bed_id where a.id = $1`,
          [payment.admission_id]
        );
      }
      return { payment, patient, visit, items, admission };
    }
  },
  {
    method: "POST",
    path: "/payments/:id/cancel",
    access: "admin",
    async handler(ctx) {
      const id = v.id(ctx.params.id, "Receipt");
      const reason = v.text((await ctx.json()).reason, "Reason", { required: true, max: 300 });
      await db.tx(async (t) => {
        const payment = await t.one("select * from payments where id = $1 for update", [id]);
        if (!payment) throw notFound("Receipt");
        if (payment.cancelled_at) throw new HttpError(409, "This receipt is already cancelled.");
        if (payment.op_visit_id) throw new HttpError(409, "OP receipts are cancelled by cancelling the visit.");
        if (payment.admission_id) {
          const admission = await t.one("select status from admissions where id = $1 for update", [payment.admission_id]);
          if (admission.status !== "admitted") throw new HttpError(409, "The admission is closed, so its receipts cannot be cancelled.");
        }
        await t.query("update payments set cancelled_at = now(), cancelled_by = $2, cancel_reason = $3 where id = $1", [id, ctx.user.id, reason]);
        await audit(t, ctx.user, "cancel", "payment", id, `${format.receipt(payment.receipt_no)} ${payment.kind} ${payment.amount}: ${reason}`);
      });
      return { ok: true };
    }
  }
];
