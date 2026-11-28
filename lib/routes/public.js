const db = require("../db");
const v = require("../validate");
const { reply } = require("../http");
const { rateLimit } = require("../common");

module.exports = [
  {
    method: "GET",
    path: "/public/site-images",
    access: "public",
    async handler() {
      const rows = await db.query(
        `select id, slot, url, width, height, caption_en, caption_te from site_images
         where published order by slot, sort_order, created_at desc`
      );
      const pick = (slot) => rows.find((row) => row.slot === slot) || null;
      return reply(200, {
        hero: pick("hero"),
        doctor: pick("doctor"),
        gallery: rows.filter((row) => row.slot === "gallery")
      }, { "Cache-Control": "public, max-age=0, s-maxage=60, stale-while-revalidate=600" });
    }
  },
  {
    method: "POST",
    path: "/public/consultation",
    access: "public",
    async handler(ctx) {
      const body = await ctx.json();
      if (body.website) return { ok: true };
      await rateLimit(`consult:${ctx.ip}`, 5, 60 * 60, "Too many requests from this device. Please call the hospital instead.");
      await db.query(
        `insert into consultation_requests (concern, mode, preferred_day, slot, doctor_pref, name, phone, note, lang)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          v.text(body.concern, "Concern", { max: 120 }),
          v.oneOf(body.mode, "Call type", ["video", "phone"], { required: true }),
          v.date(body.day, "Day"),
          v.oneOf(body.slot, "Part of day", ["morning", "afternoon", "evening"]),
          v.text(body.doctor, "Doctor", { max: 120 }),
          v.text(body.name, "Name", { required: true, min: 2, max: 100 }),
          v.mobile(body.phone, "Phone", { required: true }),
          v.text(body.note, "Note", { required: true, min: 8, max: 1500 }),
          v.oneOf(body.lang, "Language", ["en", "te"], { fallback: "en" })
        ]
      );
      return { ok: true };
    }
  }
];
