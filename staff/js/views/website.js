import { h, clear, field, input, button, busy, toast, showError, card, pageHead, confirmDialog } from "../ui.js";
import { api, get, put, post, del } from "../api.js";
import { navigate } from "../app.js";

const SLOTS = {
  hero: {
    title: "Banner photo",
    help: "Shown at the top of the home page, in place of the drawing of the building. Use a wide, bright photo of the hospital front.",
    maxSide: 1920,
    empty: "No banner photo. The website shows the illustrated building."
  },
  doctor: {
    title: "Doctor's photo",
    help: "Shown in a circle on the doctor card. Use a clear photo of the face, taken in good light.",
    maxSide: 900,
    empty: "No photo. The website shows the drawing of a doctor."
  },
  gallery: {
    title: "Hospital gallery",
    help: "Photos of the building, rooms, labour ward and equipment. Shown as a new Gallery section on the home page. Never upload photos of patients without their written consent.",
    maxSide: 1600,
    empty: "No gallery photos yet. The Gallery section stays hidden until one is added."
  }
};

async function prepare(file, maxSide) {
  if (!file.type.startsWith("image/")) throw new Error(`${file.name} is not a photo.`);
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => {
    throw new Error("this browser cannot read the photo. Save it as JPEG and try again.");
  });
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.getContext("2d").drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const encode = (type) => new Promise((resolve) => canvas.toBlob(resolve, type, 0.84));
  let blob = await encode("image/webp");
  if (!blob || blob.type !== "image/webp") blob = await encode("image/jpeg");
  if (blob.size > 4 * 1024 * 1024) throw new Error(`${file.name} is still too large after resizing.`);
  return { blob, width, height };
}

async function upload(slot, file, captions = {}) {
  const { blob, width, height } = await prepare(file, SLOTS[slot].maxSide);
  const params = new URLSearchParams({ slot, width, height, caption_en: captions.en || "", caption_te: captions.te || "" });
  return api(`/images?${params}`, { method: "POST", raw: blob, contentType: blob.type });
}

function imageEditor(img, { onMove } = {}) {
  const en = input("caption_en", { value: img.caption_en, maxlength: 160, placeholder: "What the photo shows" });
  const te = input("caption_te", { value: img.caption_te, maxlength: 160, lang: "te", placeholder: "తెలుగులో వివరణ" });
  const shown = h("input", { type: "checkbox", name: "published", checked: img.published });
  const save = button("Save", { class: "btn btn-small" });
  save.addEventListener("click", () => busy(save, async () => {
    try {
      await put(`/images/${img.id}`, { caption_en: en.value, caption_te: te.value, published: shown.checked });
      toast(shown.checked ? "Saved. The website updates within a minute." : "Saved. The photo is hidden from the website.");
    } catch (err) { showError(err); }
  }));
  const remove = button("Delete", { class: "btn btn-ghost btn-small" });
  remove.addEventListener("click", async () => {
    if (!(await confirmDialog("Delete this photo?", "It is removed from the website and from storage.", { confirm: "Delete", danger: true }))) return;
    try { await del(`/images/${img.id}`); toast("Photo deleted."); navigate("#/website"); } catch (err) { showError(err); }
  });
  return h("figure", { class: `photo${img.published ? "" : " is-hidden"}` },
    h("img", { src: img.url, alt: img.caption_en || "", width: img.width, height: img.height, loading: "lazy" }),
    h("figcaption", null,
      field("Caption (English)", en),
      field("Caption (Telugu)", te),
      h("label", { class: "check" }, shown, " Show on the website"),
      h("div", { class: "inline" },
        onMove ? button("←", { class: "btn btn-ghost btn-small", "aria-label": "Move earlier", onclick: () => onMove(-1) }) : null,
        onMove ? button("→", { class: "btn btn-ghost btn-small", "aria-label": "Move later", onclick: () => onMove(1) }) : null,
        h("span", { class: "spacer" }), remove, save)
    )
  );
}

function uploader(slot, { multiple = false, replacing = false } = {}) {
  const file = h("input", { type: "file", accept: "image/jpeg,image/png,image/webp,image/heic,image/heif", multiple, "aria-label": "Choose photo" });
  const en = input("new_caption_en", { maxlength: 160, placeholder: "Caption in English (optional)" });
  const te = input("new_caption_te", { maxlength: 160, lang: "te", placeholder: "Caption in Telugu (optional)" });
  const go = button(replacing ? "Replace photo" : multiple ? "Upload photos" : "Upload photo");
  const status = h("p", { class: "hint", "aria-live": "polite" });
  go.addEventListener("click", () => busy(go, async () => {
    const files = [...file.files];
    if (!files.length) { showError(new Error("Choose a photo first.")); return; }
    let done = 0;
    for (const f of files) {
      status.textContent = `Uploading ${done + 1} of ${files.length}…`;
      try {
        await upload(slot, f, multiple && files.length > 1 ? {} : { en: en.value, te: te.value });
        done++;
      } catch (err) {
        showError(new Error(`${f.name}: ${err.message}`));
      }
    }
    status.textContent = "";
    if (done) {
      toast(`${done} photo${done === 1 ? "" : "s"} uploaded. The website updates within a minute.`);
      navigate("#/website");
    }
  }));
  return h("div", { class: "uploader" },
    file,
    multiple ? h("p", { class: "hint" }, "You can pick several photos at once. Add captions after uploading.") : h("div", { class: "grid grid-2" }, en, te),
    h("div", { class: "inline" }, go),
    status
  );
}

export async function websiteView() {
  const { images } = await get("/images");
  const bySlot = (slot) => images.filter((img) => img.slot === slot);
  const gallery = bySlot("gallery");
  const grid = h("div", { class: "photo-grid" });

  function renderGallery() {
    clear(grid, gallery.length ? gallery.map((img, i) => imageEditor(img, {
      onMove: async (step) => {
        const j = i + step;
        if (j < 0 || j >= gallery.length) return;
        [gallery[i], gallery[j]] = [gallery[j], gallery[i]];
        renderGallery();
        try { await post("/images/reorder", { ids: gallery.map((g) => g.id) }); } catch (err) { showError(err); }
      }
    })) : h("p", { class: "muted" }, SLOTS.gallery.empty));
  }
  renderGallery();

  const single = (slot) => {
    const current = bySlot(slot)[0];
    return card(SLOTS[slot].title,
      h("p", { class: "muted" }, SLOTS[slot].help),
      current ? h("div", { class: `photo-grid single slot-${slot}` }, imageEditor(current)) : h("p", { class: "notice" }, SLOTS[slot].empty),
      uploader(slot, { replacing: Boolean(current) })
    );
  };

  return h("div", null,
    pageHead("Website photos", h("a", { href: "/", target: "_blank", rel: "noopener", class: "btn btn-secondary" }, "View the website ↗")),
    h("p", { class: "muted" }, "Photos are resized before upload. Captions describe the photo for visitors who use screen readers, so write what it shows."),
    single("hero"),
    single("doctor"),
    card(SLOTS.gallery.title, h("p", { class: "muted" }, SLOTS.gallery.help), grid, uploader("gallery", { multiple: true }))
  );
}
