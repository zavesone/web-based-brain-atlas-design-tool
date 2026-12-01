import { loadBitmapImage } from "./bitmap-image";
import type { BitmapImage } from "./bitmap-image";
import type { FlatMapView } from "./flatmap";

export function createBitmapControls(view: FlatMapView) {
  const wrap = document.createElement("div");
  wrap.className = "bitmap-controls";
  const trigger = document.createElement("button");
  trigger.type = "button";
  trigger.className = "zoom-btn reset-btn bitmap-trigger";
  trigger.textContent = "Bitmap";
  trigger.setAttribute("aria-label", "Choose bitmap texture");
  trigger.setAttribute("aria-haspopup", "dialog");
  trigger.setAttribute("aria-expanded", "false");
  const dialog = document.createElement("div");
  dialog.className = "bitmap-popover";
  dialog.popover = "auto";
  dialog.setAttribute("role", "dialog");
  dialog.setAttribute("aria-label", "Bitmap textures");
  const heading = document.createElement("div");
  heading.className = "bitmap-heading";
  heading.textContent = "Bitmap textures";
  const hint = document.createElement("div");
  hint.className = "bitmap-hint";
  hint.textContent = "One image covers the flat map. Turn Fills on to see it.";
  const choices = document.createElement("div");
  choices.className = "bitmap-choices";
  const upload = document.createElement("button");
  upload.type = "button";
  upload.className = "bitmap-upload zoom-btn reset-btn";
  upload.textContent = "Add images…";
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".png,.jpg,.jpeg,.webp,.bmp";
  input.multiple = true;
  input.hidden = true;
  const status = document.createElement("div");
  status.className = "bitmap-status";
  status.setAttribute("role", "status");
  dialog.append(heading, hint, choices, upload, input, status);
  wrap.append(trigger, dialog);
  const images: BitmapImage[] = [];
  let selected: BitmapImage | null = null;

  const position = () => {
    if (!dialog.matches(":popover-open")) return;
    const r = trigger.getBoundingClientRect();
    const width = dialog.getBoundingClientRect().width;
    dialog.style.left = `${Math.max(8, Math.min(r.right - width, window.innerWidth - width - 8))}px`;
    dialog.style.top = `${r.bottom + 6}px`;
    dialog.style.maxHeight = `${Math.max(100, window.innerHeight - r.bottom - 14)}px`;
  };
  const choose = (image: BitmapImage | null) => {
    selected = image;
    status.textContent = "";
    view.setBitmapImage(image);
    trigger.classList.toggle("bitmap-active", image !== null);
    trigger.title = image ? `Bitmap texture · ${image.name}` : "Replace atlas colors with an image";
    renderChoices();
  };
  function renderChoices(): void {
    choices.replaceChildren();
    for (const image of [null, ...images]) {
      const row = document.createElement("div");
      row.className = "bitmap-row";
      const button = document.createElement("button");
      button.type = "button";
      button.className = "bitmap-choice";
      button.setAttribute("aria-pressed", String(selected === image));
      button.setAttribute("aria-label", image ? `Use ${image.name}` : "Palette colors");
      if (image) {
        const preview = document.createElement("img");
        preview.src = image.dataUrl;
        preview.alt = "";
        button.appendChild(preview);
      } else {
        const preview = document.createElement("span");
        preview.className = "bitmap-original-preview";
        button.appendChild(preview);
      }
      const name = document.createElement("span");
      name.textContent = image?.name ?? "Palette colors";
      button.title = image ? `${image.name} · ${image.canvas.width} × ${image.canvas.height}` : "Use the current brain-region palette";
      button.appendChild(name);
      button.addEventListener("click", () => { choose(image); dialog.hidePopover(); trigger.focus(); });
      row.appendChild(button);
      if (image) {
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "zoom-btn bitmap-remove";
        remove.textContent = "×";
        remove.setAttribute("aria-label", `Remove ${image.name}`);
        remove.addEventListener("click", () => {
          images.splice(images.indexOf(image), 1);
          if (selected === image) choose(null);
          else renderChoices();
        });
        row.appendChild(remove);
      }
      choices.appendChild(row);
    }
  }
  upload.addEventListener("click", () => input.click());
  input.addEventListener("change", async () => {
    const files = Array.from(input.files ?? []);
    input.value = "";
    if (!files.length) return;
    upload.disabled = true;
    status.textContent = "Opening images…";
    const errors: string[] = [];
    let first: BitmapImage | null = null;
    for (const file of files) {
      try {
        const image = await loadBitmapImage(file, view.maxBitmapSize);
        images.push(image);
        first ??= image;
      } catch (error) {
        errors.push(`${file.name}: ${error instanceof Error ? error.message : "Couldn't open this image."}`);
      }
    }
    if (first) choose(first);
    status.textContent = errors.join(" ");
    upload.disabled = false;
    position();
  });
  trigger.addEventListener("click", () => { dialog.togglePopover(); position(); });
  dialog.addEventListener("toggle", () => {
    trigger.setAttribute("aria-expanded", String(dialog.matches(":popover-open")));
  });
  renderChoices();
  trigger.title = "Replace atlas colors with an image";
  return {element:wrap,clear:()=>choose(null)};
}
