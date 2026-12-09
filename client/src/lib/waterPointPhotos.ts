const keyPattern = /^waterPointPhotos\.(builtIn|added)\.\d+$/;
const mediaPattern = /^\/api\/media\/[a-f0-9]{64}$/;

export const MAX_WATER_POINT_PHOTOS = 10;
export type WaterPointPhotoKey = `waterPointPhotos.${"builtIn" | "added"}.${number}`;
export type WaterPointPhotos = Partial<Record<WaterPointPhotoKey, string[]>>;
export const NO_POINT_PHOTOS: string[] = [];

// Built-in and database-generated IDs can overlap. They never share a photo setting.
export function waterPointPhotoKey(id: number, builtIn: boolean): WaterPointPhotoKey {
  return `waterPointPhotos.${builtIn ? "builtIn" : "added"}.${id}`;
}

export function readWaterPointPhotos(settings: Record<string, unknown>): WaterPointPhotos {
  const result: WaterPointPhotos = {};
  for (const [key, value] of Object.entries(settings)) {
    if (!keyPattern.test(key) || typeof value !== "string") continue;
    try {
      const photos: unknown = JSON.parse(value);
      if (Array.isArray(photos)) {
        result[key as WaterPointPhotoKey] = [...new Set(photos.filter(
          (url): url is string => typeof url === "string" && mediaPattern.test(url),
        ))];
      }
    } catch { /* An invalid setting must not hide the other water points. */ }
  }
  return result;
}

const samePhotos = (first: string[], second: string[]) => first.length === second.length && first.every((url, i) => url === second[i]);

export async function saveWaterPointPhotos(key: WaterPointPhotoKey, photos: string[], previous: string[]): Promise<string[]> {
  const urls = [...new Set(photos)];
  if (!keyPattern.test(key) || urls.length > MAX_WATER_POINT_PHOTOS || urls.some(url => !mediaPattern.test(url))) {
    throw new Error("Не удалось сохранить список фотографий. Проверьте выбранные файлы.");
  }
  const current = await fetch("/api/site-data", { cache: "no-store" });
  if (!current.ok) throw new Error("Не удалось проверить сохранённые фотографии. Попробуйте ещё раз.");
  const snapshot = await current.json();
  if (!snapshot.settings || typeof snapshot.settings !== "object" || Array.isArray(snapshot.settings)) {
    throw new Error("Не удалось прочитать сохранённые фотографии. Попробуйте ещё раз.");
  }
  const saved = readWaterPointPhotos(snapshot.settings)[key] ?? NO_POINT_PHOTOS;
  if (samePhotos(saved, urls)) return urls;
  if (!samePhotos(saved, previous)) {
    throw new Error("Фотографии уже изменились в другой вкладке. Откройте карточку заново и повторите изменения.");
  }
  const response = await fetch("/api/admin/settings", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ [key]: JSON.stringify(urls) }),
  });
  if (!response.ok) {
    const result = await response.json().catch(() => null) as { error?: string } | null;
    throw new Error(result?.error ?? "Не удалось сохранить фотографии водомата. Попробуйте ещё раз.");
  }
  return urls;
}
