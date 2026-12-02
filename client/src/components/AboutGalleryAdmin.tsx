import { useEffect, useRef, useState } from "react";
import { ArrowRight, Trash2 } from "lucide-react";
import { compressPhoto, uploadPhoto } from "@/lib/sitePhotos";
import { getAboutGallery, type GalleryPhoto } from "@/lib/aboutGallery";

export default function AboutGalleryAdmin() {
  const [photos, setPhotos] = useState<GalleryPhoto[]>([]);
  const [draft, setDraft] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const locked = useRef(false);

  const run = async (work: () => Promise<void>) => {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError("");
    setStatus("");
    try { await work(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Не удалось выполнить действие."); }
    finally { locked.current = false; setBusy(false); }
  };

  const refresh = () => run(async () => {
    setPhotos(await getAboutGallery());
    setReady(true);
  });
  useEffect(() => { void refresh(); }, []);

  const prepare = (files: File[]) => run(async () => {
    if (!files.length) return;
    if (draft.length + files.length > 10) throw new Error("За один раз можно добавить до 10 фотографий. Сохраните текущий набор и добавьте остальные.");
    const next: string[] = [];
    for (const file of files) next.push(await compressPhoto(file));
    setDraft((current) => [...current, ...next]);
  });

  const publish = () => run(async () => {
    for (const source of draft) {
      const url = await uploadPhoto(source);
      const response = await fetch("/api/admin/about-gallery", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: url.split("/").at(-1) }),
      });
      const result = await response.json().catch(() => null) as { photo?: GalleryPhoto; error?: string } | null;
      if (!response.ok || !result?.photo) throw new Error(result?.error ?? "Не удалось добавить фото в галерею. Повторите попытку для оставшихся фото.");
      const saved = result.photo;
      setPhotos((current) => current.some((item) => item.id === saved.id) ? current : [...current, saved]);
      setDraft((current) => current.slice(1));
    }
    setStatus("Фотографии опубликованы в окне «О нас».");
  });

  const remove = (id: string) => run(async () => {
    const response = await fetch(`/api/admin/about-gallery/${id}`, { method: "DELETE" });
    if (!response.ok) {
      const result = await response.json().catch(() => null) as { error?: string } | null;
      throw new Error(result?.error ?? "Не удалось удалить фотографию. Попробуйте снова.");
    }
    setPhotos((current) => current.filter((item) => item.id !== id));
    setStatus("Фотография удалена из галереи.");
  });

  return (
    <section className="admin-orders-panel" aria-label="Галерея цеха">
      <div className="admin-panel-head">
        <strong>Галерея цеха</strong>
        <button type="button" className="text-button" disabled={busy} onClick={() => void refresh()}>Обновить <ArrowRight size={14} /></button>
      </div>
      <p className="partner-admin-intro">Эти фотографии появятся только в окне «О нас: технология очистки, цех и фото». Сжатие выполняется автоматически.</p>
      {error && <p className="partner-admin-error" role="alert">{error}</p>}
      {status && <p className="partner-admin-notice" role="status">{status}</p>}
      <label className="admin-upload">Выбрать фото цеха
        <input type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={busy || !ready} onChange={(event) => {
          const files = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = "";
          void prepare(files);
        }} />
      </label>
      {draft.length > 0 && <>
        <div className="admin-photo-list">
          {draft.map((src, index) => <div key={index}>
            <img src={src} alt={`Предпросмотр фото ${index + 1}`} />
            <button type="button" aria-label={`Убрать фото ${index + 1} из загрузки`} disabled={busy} onClick={() => setDraft((items) => items.filter((_, i) => i !== index))}><Trash2 size={14} /></button>
          </div>)}
        </div>
        <button type="button" className="button button-primary" disabled={busy} onClick={() => void publish()}>{busy ? "Сохраняем…" : "Добавить фото в галерею"}</button>
      </>}
      {ready && !photos.length && <p className="admin-empty">В галерее пока нет фотографий.</p>}
      <div className="admin-photo-list">
        {photos.map(({ id, url }, index) => <div key={id}>
          <img src={url} loading="lazy" alt={`Опубликованное фото ${index + 1}`} />
          <button type="button" aria-label={`Удалить фото ${index + 1} из галереи`} disabled={busy} onClick={() => {
            if (window.confirm("Удалить эту фотографию из галереи цеха?")) void remove(id);
          }}><Trash2 size={14} /></button>
        </div>)}
      </div>
    </section>
  );
}
