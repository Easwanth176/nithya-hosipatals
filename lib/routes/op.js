const db = require("../db");
const v = require("../validate");
const { HttpError } = require("../http");
const { audit, notFound, format } = require("../common");
const { patientFields, insertPatient, updatePatient, reviewOptions, searchClause } = require("../patient");
const { itemsFrom, itemsTotal, paymentFields, insertItems, insertPayment } = require("../billing");

const TODAY = "(now() at time zone 'Asia/Kolkata')::date";

function clinicalFields(body) {
  return {
    referral_doctor: v.text(body.referral_doctor, "Referral doctor", { max: 120 }),
    consult_doctor: v.text(body.consult_doctor, "Consulting doctor", { max: 120 }),
    temp: v.text(body.temp, "Temperature", { max: 20 }),
    weight_kg: v.decimal(body.weight_kg, "Weight", { min: 0.3, max: 400 }),
    height_cm: v.decimal(body.height_cm, "Height", { min: 20, max: 250 }),
    bp: v.text(body.bp, "Blood pressure", { max: 20 }),
    complaint: v.text(body.complaint, "Complaint", { max: 1000 }),
    narration: v.text(body.narration, "Narration", { max: 2000 })
  };
}

async function visitDetail(runner, id) {
  const visit = await runner.one(
    `select o.*, d.name as doctor_name, d.qualification as doctor_qualification, dep.name as department_name,
            u.full_name as created_by_name
     from op_visits o join doctors d on d.id = o.doctor_id
     left join departments dep on dep.id = o.department_id
     left join users u on u.id = o.created_by
     where o.id = $1`,
    [id]
  );
  if (!visit) return null;
  const [patient, items, payments] = await Promise.all([
    runner.one("select * from patients where id = $1", [visit.patient_id]),
    runner.query("select * from bill_items where op_visit_id = $1 order by id", [id]),
    runner.query("select * from payments where op_visit_id = $1 order by id", [id])
  ]);
  return { visit, patient, items, payments, total: itemsTotal(items) };
}

module.exports = [
  {
    method: "POST",
    path: "/op-visits",
    access: "staff",
    async handler(ctx) {
      const body = await ctx.json();
      const patientId = v.id(body.patient_id, "Patient");
      const patientInput = body.patient ? patientFields(body.patient) : null;
      if (!patientId && !patientInput) v.fail("Enter the patient details or pick an existing patient.");
      const doctorId = v.id(body.doctor_id, "Doctor", { required: true });
      const departmentId = v.id(body.department_id, "Department");
      const kind = v.oneOf(body.kind, "Visit type", ["new", "review"], { fallback: "new" });
      const clinical = clinicalFields(body);
      const items = itemsFrom(body.items);
      const total = itemsTotal(items);
      const payment = paymentFields(body.payment);
      if (kind === "new" && total <= 0) v.fail("A new visit needs at least one charge. Use a review visit for free follow-ups.");

      const created = await db.tx(async (t) => {
        let patient;
        if (patientId) {
          patient = await t.one("select * from patients where id = $1 for update", [patientId]);
          if (!patient) throw notFound("Patient");
          if (patientInput) patient = await updatePatient(t, patientId, patientInput, ctx.user);
        } else {
          patient = await insertPatient(t, patientInput, ctx.user);
        }

        const doctor = await t.one("select * from doctors where id = $1 and active", [doctorId]);
        if (!doctor) v.fail("Choose an active doctor.");

        let reviewOf = null;
        if (kind === "review") {
          const options = await reviewOptions(t, patient.id);
          const option = options.find((o) => o.visit_id === Number(body.review_of)) || options.find((o) => o.doctor_id === doctor.id);
          if (!option) throw new HttpError(400, "No free review visit is left for this patient with this doctor. Register a new visit.");
          reviewOf = option.visit_id;
        }

        const counter = await t.one(
          `insert into counters (name, period, n) values ('opd', to_char(${TODAY}, 'YYYY-MM-DD'), 1)
           on conflict (name, period) do update set n = counters.n + 1
           returning n`
        );
        const visit = await t.one(
          `insert into op_visits (visit_day, reg_seq, patient_id, department_id, doctor_id, referral_doctor, consult_doctor,
             kind, review_of, visits_allowed, valid_till, temp, weight_kg, height_cm, bp, complaint, narration, created_by, updated_by)
           values (${TODAY}, $1, $2, $3, $4, $5, $6, $7, $8, $9,
             case when $9::int is null then null else ${TODAY} + $10::int end,
             $11, $12, $13, $14, $15, $16, $17, $17)
           returning *`,
          [
            counter.n, patient.id, departmentId || doctor.department_id, doctor.id, clinical.referral_doctor, clinical.consult_doctor,
            kind, reviewOf, kind === "new" ? doctor.visits_allowed : null, doctor.validity_days,
            clinical.temp, clinical.weight_kg, clinical.height_cm, clinical.bp, clinical.complaint, clinical.narration, ctx.user.id
          ]
        );
        await insertItems(t, { op_visit_id: visit.id }, items, ctx.user);
        let receipt = null;
        if (total > 0) {
          receipt = await insertPayment(t, { patient_id: patient.id, op_visit_id: visit.id, kind: "op", amount: total, ...payment }, ctx.user);
        }
        await audit(t, ctx.user, "create", "op_visit", visit.id,
          `${format.op(visit.reg_seq)} for ${format.patient(patient.patient_no)}, ${kind}, total ${total}${patientId ? "" : ", new patient"}`);
        return { visit_id: visit.id, patient_id: patient.id, payment_id: receipt ? receipt.id : null };
      });
      return created;
    }
  },
  {
    method: "GET",
    path: "/op-visits",
    access: "staff",
    async handler(ctx) {
      const from = v.date(ctx.query.get("from"), "From date");
      const to = v.date(ctx.query.get("to"), "To date");
      const q = v.text(ctx.query.get("q"), "Search", { max: 80 });
      const params = [];
      const where = [];
      params.push(from);
      where.push(`o.visit_day >= coalesce($${params.length}::date, ${TODAY})`);
      params.push(to);
      where.push(`o.visit_day <= coalesce($${params.length}::date, ${TODAY})`);
      if (q) {
        const reg = q.match(/^opd\s*\/?\s*0*(\d{1,6})$/i);
        if (reg) {
          params.push(Number(reg[1]));
          where.push(`o.reg_seq = $${params.length}`);
        } else {
          where.push(searchClause(q, params));
        }
      }
      const rows = await db.query(
        `select o.id, o.visit_day, o.reg_seq, o.visited_at, o.kind, o.status, o.complaint,
                p.id as patient_id, p.patient_no, p.title, p.first_name, p.surname, p.town, p.mobile,
                d.name as doctor_name,
                coalesce((select sum(qty * rate) from bill_items b where b.op_visit_id = o.id), 0) as total,
                (select mode from payments pay where pay.op_visit_id = o.id order by id limit 1) as mode,
                (select id from payments pay where pay.op_visit_id = o.id order by id limit 1) as payment_id
         from op_visits o join patients p on p.id = o.patient_id join doctors d on d.id = o.doctor_id
         where ${where.join(" and ")}
         order by o.visited_at desc limit 300`,
        params
      );
      return { visits: rows };
    }
  },
  {
    method: "GET",
    path: "/op-visits/:id",
    access: "staff",
    async handler(ctx) {
      const detail = await visitDetail(db, v.id(ctx.params.id, "Visit"));
      if (!detail) throw notFound("Visit");
      return detail;
    }
  },
  {
    method: "PUT",
    path: "/op-visits/:id",
    access: "staff",
    async handler(ctx) {
      const id = v.id(ctx.params.id, "Visit");
      const c = clinicalFields(await ctx.json());
      const visit = await db.one(
        `update op_visits set referral_doctor = $2, consult_doctor = $3, temp = $4, weight_kg = $5, height_cm = $6,
           bp = $7, complaint = $8, narration = $9, updated_by = $10, updated_at = now()
         where id = $1 and status = 'active' returning *`,
        [id, c.referral_doctor, c.consult_doctor, c.temp, c.weight_kg, c.height_cm, c.bp, c.complaint, c.narration, ctx.user.id]
      );
      if (!visit) throw new HttpError(404, "Visit not found, or it was cancelled.");
      await audit(db, ctx.user, "update", "op_visit", id, format.op(visit.reg_seq));
      return visitDetail(db, id);
    }
  },
  {
    method: "POST",
    path: "/op-visits/:id/cancel",
    access: "admin",
    async handler(ctx) {
      const id = v.id(ctx.params.id, "Visit");
      const reason = v.text((await ctx.json()).reason, "Reason", { required: true, max: 300 });
      await db.tx(async (t) => {
        const visit = await t.one("update op_visits set status = 'cancelled', cancel_reason = $2, updated_by = $3, updated_at = now() where id = $1 and status = 'active' returning *", [id, reason, ctx.user.id]);
        if (!visit) throw new HttpError(404, "Visit not found, or it is already cancelled.");
        await t.query(
          "update payments set cancelled_at = now(), cancelled_by = $2, cancel_reason = $3 where op_visit_id = $1 and cancelled_at is null",
          [id, ctx.user.id, `Visit cancelled: ${reason}`]
        );
        await audit(t, ctx.user, "cancel", "op_visit", id, `${format.op(visit.reg_seq)} on ${visit.visit_day}: ${reason}`);
      });
      return visitDetail(db, id);
    }
  }
];
