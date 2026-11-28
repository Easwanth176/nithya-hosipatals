const { put, del } = require("@vercel/blob");
const db = require("../db");
const v = require("../validate");
const { HttpError, readBody } = require("../http");
const { audit, notFound } = require("../common");

const SLOTS = ["hero", "doctor", "gallery"];
const MAX_BYTES = 4 * 1024 * 1024;
const TYPES = {
  "image/webp": (b) => b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP",
  "image/jpeg": (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  "image/png": (b) => b.toString("hex", 0, 8) === "89504e470d0a1a0a"
};

async function removeBlobs(urls) {
  if (!urls.length) return;
  try {
    await del(urls);
  } catch (err) {
    console.error("Blob delete failed", err);
  }
}

module.exports = [
  {
    method: "GET",
    path: "/images",
    access: "staff",
    async handler() {
      const images = await db.query(
        `select i.*, u.full_name as uploaded_by from site_images i left join users u on u.id = i.created_by
         order by i.slot, i.sort_order, i.created_at desc`
      );
      return { images };
    }
  },
  {
    method: "POST",
    path: "/images",
    access: "staff",
    async handler(ctx) {
      const slot = v.oneOf(ctx.query.get("slot"), "Photo place", SLOTS, { required: true });
      const width = v.int(ctx.query.get("width"), "Width", { min: 50, max: 10000, required: true });
      const height = v.int(ctx.query.get("height"), "Height", { min: 50, max: 10000, required: true });
      const captionEn = v.text(ctx.query.get("caption_en"), "English caption", { max: 160 });
      const captionTe = v.text(ctx.query.get("caption_te"), "Telugu caption", { max: 160 });
      const type = String(ctx.req.headers["content-type"] || "").split(";")[0].trim();
      if (!TYPES[type]) throw new HttpError(415, "Upload a JPEG, PNG or WebP photo.");
      const buffer = await readBody(ctx.req, MAX_BYTES);
      if (buffer.length < 100 || !TYPES[type](buffer)) throw new HttpError(400, "The file is not a valid photo.");

      const ext = type.split("/")[1].replace("jpeg", "jpg");
      const blob = await put(`site/${slot}/${slot}.${ext}`, buffer, {
        access: "public",
        addRandomSuffix: true,
        contentType: type,
        cacheControlMaxAge: 31536000
      });

      let replaced = [];
      let image;
      try {
        image = await db.tx(async (t) => {
          if (slot !== "gallery") {
            replaced = await t.query("delete from site_images where slot = $1 returning url", [slot]);
          }
          const order = await t.one("select coalesce(max(sort_order), 0) + 1 as n from site_images where slot = $1", [slot]);
          const row = await t.one(
            `insert into site_images (slot, url, pathname, width, height, caption_en, caption_te, sort_order, created_by)
             values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning *`,
            [slot, blob.url, blob.pathname, width, height, captionEn, captionTe, order.n, ctx.user.id]
          );
          await audit(t, ctx.user, "upload", "site_image", row.id, `${slot}${replaced.length ? " (replaced previous photo)" : ""}`);
          return row;
        });
      } catch (err) {
        await removeBlobs([blob.url]);
        throw err;
      }
      await removeBlobs(replaced.map((r) => r.url));
      return { image };
    }
  },
  {
    method: "PUT",
    path: "/images/:id",
    access: "staff",
    async handler(ctx) {
      const id = v.id(ctx.params.id, "Photo");
      const body = await ctx.json();
      const image = await db.one(
        `update site_images set caption_en = $2, caption_te = $3, published = $4, updated_at = now()
         where id = $1 returning *`,
        [id, v.text(body.caption_en, "English caption", { max: 160 }), v.text(body.caption_te, "Telugu caption", { max: 160 }), v.bool(body.published)]
      );
      if (!image) throw notFound("Photo");
      await audit(db, ctx.user, "update", "site_image", id, `${image.slot}, ${image.published ? "shown" : "hidden"}`);
      return { image };
    }
  },
  {
    method: "POST",
    path: "/images/reorder",
    access: "staff",
    async handler(ctx) {
      const ids = (await ctx.json()).ids;
      if (!Array.isArray(ids) || ids.length > 200) v.fail("Send the photo order as a list.");
      const clean = ids.map((value) => v.id(value, "Photo", { required: true }));
      await db.tx(async (t) => {
        for (let i = 0; i < clean.length; i++) {
          await t.query("update site_images set sort_order = $2 where id = $1 and slot = 'gallery'", [clean[i], i + 1]);
        }
        await audit(t, ctx.user, "reorder", "site_image", "", "gallery");
      });
      return { ok: true };
    }
  },
  {
    method: "DELETE",
    path: "/images/:id",
    access: "staff",
    async handler(ctx) {
      const id = v.id(ctx.params.id, "Photo");
      const image = await db.one("delete from site_images where id = $1 returning *", [id]);
      if (!image) throw notFound("Photo");
      await audit(db, ctx.user, "delete", "site_image", id, image.slot);
      await removeBlobs([image.url]);
      return { ok: true };
    }
  }
];
