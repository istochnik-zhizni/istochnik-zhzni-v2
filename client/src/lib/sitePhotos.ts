export const MAX_PHOTO_BYTES = 1_500_000;
const MAX_PHOTO_SIDE = 1200;

function readBlob(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Не удалось прочитать фотографию."));
    reader.onabort = () => reject(new Error("Обработка фотографии прервана."));
    reader.onload = () => typeof reader.result === "string"
      ? resolve(reader.result)
      : reject(new Error("Не удалось прочитать фотографию."));
    reader.readAsDataURL(blob);
  });
}

/**
 * compressPhoto(file: File): Promise<string> — JPEG data URL for immediate preview.
 * Preserves aspect ratio, never upscales, limits the longest side to 1200 px and bytes to
 * 1,500,000. On decoding/canvas/compression failure rejects; never returns the original file.
 */
export async function compressPhoto(file: File): Promise<string> {
  if (!file.size) throw new Error("Выбран пустой файл фотографии.");
  if (file.type && !["image/jpeg", "image/png", "image/webp"].includes(file.type.toLowerCase())) {
    throw new Error("Выберите фотографию в формате JPEG, PNG или WebP.");
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("Не удалось открыть фотографию. Проверьте, что файл не повреждён."));
      img.src = objectUrl;
    });
    if (!image.naturalWidth || !image.naturalHeight) throw new Error("Не удалось определить размер фотографии.");
    const scale = Math.min(1, MAX_PHOTO_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    let width = Math.max(1, Math.round(image.naturalWidth * scale));
    let height = Math.max(1, Math.round(image.naturalHeight * scale));
    for (let attempt = 0; attempt < 8; attempt++) {
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Браузер не поддерживает обработку фотографий.");
      // JPEG has no alpha channel; transparent PNG/WebP areas become white, not black.
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(image, 0, 0, width, height);
      for (const quality of [0.86, 0.74, 0.6, 0.45]) {
        const blob = await new Promise<Blob>((resolve, reject) => {
          canvas.toBlob((result) => result
            ? resolve(result)
            : reject(new Error("Не удалось сжать фотографию. Попробуйте другой файл.")), "image/jpeg", quality);
        });
        if (blob.type !== "image/jpeg") throw new Error("Браузер не поддерживает сохранение фотографий в JPEG.");
        if (blob.size > 0 && blob.size <= MAX_PHOTO_BYTES) return await readBlob(blob);
      }
      width = Math.max(1, Math.floor(width * 0.8));
      height = Math.max(1, Math.floor(height * 0.8));
    }
    throw new Error("Не удалось сжать фотографию до 1,5 МБ. Выберите другой файл.");
  } catch (cause) {
    if (cause instanceof Error && /[А-Яа-яЁё]/.test(cause.message)) throw cause;
    throw new Error("Не удалось обработать фотографию. Попробуйте другой файл.");
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function validateReference(src: string): string {
  if (!src || src.length > 4096 || /[\s\\\u0000-\u001f\u007f]/.test(src) || src.includes("|||")) {
    throw new Error("Некорректная ссылка на фотографию.");
  }
  if (/^https?:\/\//i.test(src)) {
    try {
      const url = new URL(src);
      if (url.hostname && !url.username && !url.password && ["http:", "https:"].includes(url.protocol)) return src;
    } catch { /* Reject below. */ }
  } else if (src.startsWith("/") && !src.startsWith("//")) {
    try {
      const decoded = decodeURIComponent(src.split(/[?#]/, 1)[0]);
      if (!decoded.startsWith("//") && !/[\\\u0000-\u0020\u007f]/.test(decoded) &&
          !decoded.split("/").some((part) => part === "." || part === "..")) return src;
    } catch { /* Reject below. */ }
  }
  throw new Error("Укажите HTTP(S)-ссылку или безопасный локальный путь к фотографии.");
}

function photoBlob(src: string): Blob {
  if (src.length > Math.ceil(MAX_PHOTO_BYTES / 3) * 4 + 64) throw new Error("Фотография превышает допустимый размер 1,5 МБ.");
  const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/i.exec(src);
  if (!match || match[2].length % 4 !== 0) throw new Error("Некорректные данные фотографии. Выберите файл заново.");
  let binary: string;
  try {
    binary = atob(match[2]);
    if (btoa(binary) !== match[2]) throw new Error();
  } catch {
    throw new Error("Фотография содержит повреждённые данные. Выберите файл заново.");
  }
  if (!binary.length || binary.length > MAX_PHOTO_BYTES) throw new Error("Размер фотографии должен быть от 1 байта до 1,5 МБ.");
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  const mime = match[1].toLowerCase();
  const jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  const png = [137, 80, 78, 71, 13, 10, 26, 10].every((byte, i) => bytes[i] === byte);
  const webp = binary.slice(0, 4) === "RIFF" && binary.slice(8, 12) === "WEBP" &&
    ["VP8 ", "VP8L", "VP8X"].includes(binary.slice(12, 16)) && bytes.length >= 16 &&
    new DataView(bytes.buffer).getUint32(4, true) + 8 === bytes.length;
  if (!(mime === "image/jpeg" && jpeg || mime === "image/png" && png || mime === "image/webp" && webp)) {
    throw new Error("Фотография повреждена или её формат не соответствует JPEG, PNG или WebP.");
  }
  return new Blob([bytes], { type: mime });
}

/**
 * uploadPhoto(src: string): Promise<string> — retain a valid existing link without network,
 * or POST a decoded data URL as a binary Blob to /api/admin/media (same-origin cookies).
 * Expects exactly HTTP 201 JSON { url: '/api/media/<64 lowercase hex>' }; rejects otherwise.
 */
export async function uploadPhoto(src: string): Promise<string> {
  const value = src.trim();
  if (!/^data:/i.test(value)) return validateReference(value);
  const blob = photoBlob(value);
  let response: Response;
  try {
    response = await fetch("/api/admin/media", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": blob.type, Accept: "application/json" },
      body: blob,
    });
  } catch {
    throw new Error("Не удалось загрузить фотографию. Проверьте соединение и повторите попытку.");
  }
  if (response.status !== 201) {
    if (response.status === 401 || response.status === 403) throw new Error("Для загрузки фотографии войдите в панель администратора заново.");
    if (response.status === 413) throw new Error("Фотография превышает допустимый размер 1,5 МБ.");
    if (response.status === 415) throw new Error("Сервер принимает только фотографии JPEG, PNG и WebP.");
    throw new Error("Не удалось загрузить фотографию на сервер. Попробуйте ещё раз.");
  }
  const result: unknown = await response.json().catch(() => null);
  if (!result || typeof result !== "object" || !("url" in result) || typeof result.url !== "string" ||
      !/^\/api\/media\/[a-f0-9]{64}$/.test(result.url)) {
    throw new Error("Сервер вернул некорректную ссылку на фотографию. Повторите загрузку.");
  }
  return result.url;
}
