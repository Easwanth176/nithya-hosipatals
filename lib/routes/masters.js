const db = require("../db");
const v = require("../validate");
const { audit, notFound } = require("../common");

const TYPES = {
  departments: {
    label: "department",
    fields: (b) => ({
      name: v.text(b.name, "Department name", { required: true, max: 80 }).toUpperCase(),
      active: b.active === undefined ? true : v.bool(b.active)
    })
  },
  doctors: {
    label: "doctor",
    fields: (b) => ({
      name: v.text(b.name, "Doctor name", { required: true, max: 100 }),
      qualification: v.text(b.qualification, "Qualification", { max: 150 }),
      department_id: v.id(b.department_id, "Department"),
      consultation_fee: v.decimal(b.consultation_fee, "Consultation fee", { min: 0, max: 1000000, required: true }),
      visits_allowed: v.int(b.visits_allowed, "Visits per consultation", { min: 1, max: 20, required: true }),
      validity_days: v.int(b.validity_days, "Valid for days", { min: 0, max: 365, required: true }),
      active: b.active === undefined ? true : v.bool(b.active)
    })
  },
  services: {
    label: "service",
    fields: (b) => ({
      name: v.text(b.name, "Service name", { required: true, max: 120 }),
      category: v.text(b.category, "Category", { max: 60 }) || "General",
      rate: v.decimal(b.rate, "Rate", { min: 0, max: 10000000, required: true }),
      active: b.active === undefined ? true : v.bool(b.active)
    })
  },
  beds: {
    label: "bed",
    fields: (b) => ({
      ward: v.text(b.ward, "Ward / room", { required: true, max: 60 }),
      bed_no: v.text(b.bed_no, "Bed number", { required: true, max: 20 }),
      daily_rate: v.decimal(b.daily_rate, "Rate per day", { min: 0, max: 1000000, required: true }),
      active: b.active === undefined ? true : v.bool(b.active)
    })
  }
};

function typeOf(name) {
  const type = TYPES[name];
  if (!type) throw notFound("List");
  return type;
}

module.exports = [
  {
    method: "GET",
    path: "/masters",
    access: "staff",
    async handler() {
      const [departments, doctors, services, beds] = await Promise.all([
        db.query("select * from departments order by name"),
        db.query("select * from doctors order by name"),
        db.query("select * from services order by category, name"),
        db.query("select * from beds order by ward, bed_no")
      ]);
      return { departments, doctors, services, beds };
    }
  },
  {
    method: "POST",
    path: "/masters/:type",
    access: "admin",
    async handler(ctx) {
      const type = typeOf(ctx.params.type);
      const fields = type.fields(await ctx.json());
      const names = Object.keys(fields);
      const row = await db.one(
        `insert into ${ctx.params.type} (${names.join(", ")}) values (${names.map((_, i) => `$${i + 1}`).join(", ")}) returning *`,
        names.map((n) => fields[n])
      );
      await audit(db, ctx.user, "create", type.label, row.id, JSON.stringify(fields));
      return { row };
    }
  },
  {
    method: "PUT",
    path: "/masters/:type/:id",
    access: "admin",
    async handler(ctx) {
      const type = typeOf(ctx.params.type);
      const id = v.id(ctx.params.id, "Record");
      const fields = type.fields(await ctx.json());
      const names = Object.keys(fields);
      const row = await db.one(
        `update ${ctx.params.type} set ${names.map((n, i) => `${n} = $${i + 2}`).join(", ")} where id = $1 returning *`,
        [id, ...names.map((n) => fields[n])]
      );
      if (!row) throw notFound("Record");
      await audit(db, ctx.user, "update", type.label, id, JSON.stringify(fields));
      return { row };
    }
  }
];
