const v = require("./validate");

const TITLES = ["", "Mrs.", "Ms.", "Miss", "Mr.", "Baby", "Master", "Dr."];
const GENDERS = ["Female", "Male", "Other"];
const RELATIONS = ["", "W/O", "D/O", "S/O", "C/O", "M/O", "F/O"];
const BLOOD_GROUPS = ["", "A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];
const COLUMNS = [
  "title", "first_name", "surname", "gender", "dob", "age_years", "relation_type", "relation_name",
  "mobile", "phone", "address", "village", "town", "district", "blood_group", "notes"
];

function patientFields(body) {
  const fields = {
    title: v.oneOf(body.title, "Title", TITLES),
    first_name: v.text(body.first_name, "Patient name", { required: true, max: 80 }),
    surname: v.text(body.surname, "Surname", { max: 80 }),
    gender: v.oneOf(body.gender, "Gender", GENDERS, { required: true }),
    dob: v.date(body.dob, "Date of birth"),
    age_years: v.int(body.age_years, "Age", { min: 0, max: 130 }),
    relation_type: v.oneOf(body.relation_type, "Relation", RELATIONS),
    relation_name: v.text(body.relation_name, "Relation name", { max: 100 }),
    mobile: v.mobile(body.mobile, "Mobile", { required: true }),
    phone: v.text(body.phone, "Other phone", { max: 30 }),
    address: v.text(body.address, "Address", { max: 300 }),
    village: v.text(body.village, "Village / Mandal", { max: 100 }),
    town: v.text(body.town, "Town", { max: 100 }),
    district: v.text(body.district, "District", { max: 100 }),
    blood_group: v.oneOf(body.blood_group, "Blood group", BLOOD_GROUPS),
    notes: v.text(body.notes, "Notes", { max: 1000 })
  };
  if (fields.dob && fields.dob > new Date().toISOString().slice(0, 10)) v.fail("Date of birth cannot be in the future.");
  if (fields.dob) {
    const born = new Date(`${fields.dob}T00:00:00Z`);
    const now = new Date();
    let age = now.getUTCFullYear() - born.getUTCFullYear();
    if (now.getUTCMonth() < born.getUTCMonth() || (now.getUTCMonth() === born.getUTCMonth() && now.getUTCDate() < born.getUTCDate())) age--;
    fields.age_years = Math.max(0, age);
  }
  if (fields.age_years === null) v.fail("Enter the age or the date of birth.");
  return fields;
}

async function insertPatient(runner, fields, user) {
  const values = COLUMNS.map((name) => fields[name]);
  return runner.one(
    `insert into patients (${COLUMNS.join(", ")}, created_by, updated_by)
     values (${COLUMNS.map((_, i) => `$${i + 1}`).join(", ")}, $${COLUMNS.length + 1}, $${COLUMNS.length + 1})
     returning *`,
    [...values, user.id]
  );
}

async function updatePatient(runner, id, fields, user) {
  const values = COLUMNS.map((name) => fields[name]);
  return runner.one(
    `update patients set ${COLUMNS.map((name, i) => `${name} = $${i + 2}`).join(", ")},
       updated_by = $${COLUMNS.length + 2}, updated_at = now()
     where id = $1 returning *`,
    [id, ...values, user.id]
  );
}

async function reviewOptions(runner, patientId) {
  return runner.query(
    `select p.id as visit_id, p.doctor_id, p.valid_till, p.visits_allowed,
            p.visits_allowed - (select count(*) from op_visits r where (r.id = p.id or r.review_of = p.id) and r.status = 'active') as remaining
     from op_visits p
     where p.patient_id = $1 and p.kind = 'new' and p.status = 'active'
       and p.valid_till >= (now() at time zone 'Asia/Kolkata')::date
     order by p.visited_at desc`,
    [patientId]
  ).then((rows) => rows.filter((row) => row.remaining > 0));
}

function searchClause(q, params) {
  const term = q.trim();
  const number = term.match(/^(?:pat\s*\/?\s*)?(\d{1,9})$/i);
  const digits = term.replace(/\D/g, "");
  if (digits.length >= 10 && /^[\d\s+()-]+$/.test(term)) {
    params.push(digits.slice(-10));
    return `(p.mobile = $${params.length})`;
  }
  if (number) {
    params.push(Number(number[1]));
    return `(p.patient_no = $${params.length})`;
  }
  params.push(`%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
  return `((p.first_name || ' ' || p.surname) ilike $${params.length} or p.relation_name ilike $${params.length})`;
}

module.exports = { TITLES, GENDERS, RELATIONS, BLOOD_GROUPS, patientFields, insertPatient, updatePatient, reviewOptions, searchClause };
