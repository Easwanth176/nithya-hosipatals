const db = require("../db");
const v = require("../validate");
const { HttpError } = require("../http");
const { audit, notFound, format } = require("../common");
const { patientFields, updatePatient, reviewOptions, searchClause } = require("../patient");

module.exports = [
  {
    method: "GET",
    path: "/patients",
    access: "staff",
    async handler(ctx) {
      const q = v.text(ctx.query.get("q"), "Search", { max: 80 });
      const params = [];
      const where = q ? `where ${searchClause(q, params)}` : "";
      const rows = await db.query(
        `select p.id, p.patient_no, p.title, p.first_name, p.surname, p.gender, p.age_years, p.dob,
                p.relation_type, p.relation_name, p.mobile, p.town, p.village,
                (select max(visited_at) from op_visits o where o.patient_id = p.id and o.status = 'active') as last_visit,
                exists (select 1 from admissions a where a.patient_id = p.id and a.status = 'admitted') as admitted
         from patients p ${where}
         order by p.updated_at desc limit 50`,
        params
      );
      return { patients: rows };
    }
  },
  {
    method: "GET",
    path: "/patients/:id",
    access: "staff",
    async handler(ctx) {
      const id = v.id(ctx.params.id, "Patient");
      const patient = await db.one("select * from patients where id = $1", [id]);
      if (!patient) throw notFound("Patient");
      const [visits, admissions, payments, review] = await Promise.all([
        db.query(
          `select o.id, o.visit_day, o.reg_seq, o.visited_at, o.kind, o.status, o.complaint, o.valid_till, o.visits_allowed,
                  d.name as doctor_name, dep.name as department_name,
                  coalesce((select sum(qty * rate) from bill_items b where b.op_visit_id = o.id), 0) as total,
                  (select id from payments pay where pay.op_visit_id = o.id order by id limit 1) as payment_id
           from op_visits o join doctors d on d.id = o.doctor_id left join departments dep on dep.id = o.department_id
           where o.patient_id = $1 order by o.visited_at desc`,
          [id]
        ),
        db.query(
          `select a.id, a.ip_no, a.admitted_at, a.discharged_at, a.status, a.reason, a.diagnosis,
                  d.name as doctor_name, b.ward, b.bed_no
           from admissions a join doctors d on d.id = a.doctor_id join beds b on b.id = a.bed_id
           where a.patient_id = $1 order by a.admitted_at desc`,
          [id]
        ),
        db.query(
          `select id, receipt_no, kind, amount, mode, reference, received_at, cancelled_at, op_visit_id, admission_id
           from payments where patient_id = $1 order by received_at desc`,
          [id]
        ),
        reviewOptions(db, id)
      ]);
      return { patient, visits, admissions, payments, review };
    }
  },
  {
    method: "PUT",
    path: "/patients/:id",
    access: "staff",
    async handler(ctx) {
      const id = v.id(ctx.params.id, "Patient");
      const fields = patientFields(await ctx.json());
      const patient = await updatePatient(db, id, fields, ctx.user);
      if (!patient) throw notFound("Patient");
      await audit(db, ctx.user, "update", "patient", id, format.patient(patient.patient_no));
      return { patient };
    }
  },
  {
    method: "DELETE",
    path: "/patients/:id",
    access: "admin",
    async handler(ctx) {
      const id = v.id(ctx.params.id, "Patient");
      const patient = await db.one("select patient_no from patients where id = $1", [id]);
      if (!patient) throw notFound("Patient");
      const linked = await db.one(
        `select (select count(*) from op_visits where patient_id = $1)
              + (select count(*) from admissions where patient_id = $1)
              + (select count(*) from payments where patient_id = $1) as n`,
        [id]
      );
      if (linked.n > 0) throw new HttpError(409, "This patient has visits, admissions or receipts. Cancel those records instead of deleting the patient.");
      await db.query("update consultation_requests set patient_id = null where patient_id = $1", [id]);
      await db.query("delete from patients where id = $1", [id]);
      await audit(db, ctx.user, "delete", "patient", id, format.patient(patient.patient_no));
      return { ok: true };
    }
  }
];
