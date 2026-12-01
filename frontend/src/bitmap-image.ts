export interface BitmapImage {
  name: string;
  canvas: HTMLCanvasElement;
  dataUrl: string;
}

/** Decode a local raster file without uploading it; bound GPU texture dimensions. */
export async function loadBitmapImage(file: File, maxSize = 4096): Promise<BitmapImage> {
  if (!/\.(png|jpe?g|webp|bmp)$/i.test(file.name)
    && !/^image\/(png|jpeg|webp|bmp|x-ms-bmp)$/i.test(file.type)) {
    throw new Error("Choose a PNG, JPG, WebP or BMP image.");
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = Math.min(1, maxSize / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Unable to read this image.");
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    return { name: file.name, canvas, dataUrl: canvas.toDataURL("image/png") };
  } catch (error) {
    if (error instanceof Error && error.message === "Unable to read this image.") throw error;
    throw new Error("Couldn't open this image. Try PNG, JPG, WebP or BMP.");
  } finally {
    URL.revokeObjectURL(url);
  }
}
