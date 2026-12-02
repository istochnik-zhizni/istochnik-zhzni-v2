export type GalleryPhoto = { id: string; url: string };

export async function getAboutGallery(signal?: AbortSignal): Promise<GalleryPhoto[]> {
  const response = await fetch("/api/about-gallery", { cache: "no-store", signal });
  if (!response.ok) throw new Error("Не удалось загрузить галерею цеха. Попробуйте обновить список.");
  const data: unknown = await response.json();
  if (!Array.isArray(data)) throw new Error("Не удалось прочитать список фотографий цеха.");
  return data.filter((photo): photo is GalleryPhoto => Boolean(photo && typeof photo.id === "string" && /^[a-f0-9]{64}$/.test(photo.id) && photo.url === `/api/media/${photo.id}`));
}
