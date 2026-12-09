import { useRef, useState } from "react";
import { Camera, Check, ChevronDown, X } from "lucide-react";
import { compressPhoto, uploadPhoto } from "@/lib/sitePhotos";
import { MAX_WATER_POINT_PHOTOS, NO_POINT_PHOTOS, saveWaterPointPhotos, type WaterPointPhotoKey, type WaterPointPhotos } from "@/lib/waterPointPhotos";
import "./waterPointPhotos.css";

type Point = { key: WaterPointPhotoKey; address: string; landmark: string };
type AdminProps = {
  points: Point[];
  photosByPoint: WaterPointPhotos;
  ready: boolean;
  unavailable: boolean;
  onSaved: (key: WaterPointPhotoKey, photos: string[]) => void;
};

function WaterPointPhotoEditor({ point, photos, onSaved, onBusy }: {
  point: Point;
  photos: string[];
  onSaved: AdminProps["onSaved"];
  onBusy: (busy: boolean) => void;
}) {
  const [draft, setDraft] = useState<{ previous: string[]; entries: string[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const lock = useRef(false);
  const entries = draft?.entries ?? photos;
  const change = (newEntries: string[]) => {
    setDraft(current => ({ previous: current?.previous ?? photos, entries: newEntries }));
    setNotice("");
    setError("");
  };
  const run = async (task: () => Promise<void>) => {
    if (lock.current) return;
    lock.current = true;
    onBusy(true);
    setBusy(true);
    setError("");
    setNotice("");
    try { await task(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Не удалось обработать фотографии."); }
    finally { lock.current = false; onBusy(false); setBusy(false); }
  };
  const choose = (files: File[]) => run(async () => {
    if (!files.length) return;
    if (entries.length + files.length > MAX_WATER_POINT_PHOTOS) {
      throw new Error(`У одного водомата может быть до ${MAX_WATER_POINT_PHOTOS} фотографий.`);
    }
    const compressed: string[] = [];
    for (const file of files) compressed.push(await compressPhoto(file));
    change([...entries, ...compressed]);
  });
  const save = () => run(async () => {
    if (!draft) return;
    const uploaded: string[] = [];
    for (const source of draft.entries) uploaded.push(await uploadPhoto(source));
    const saved = await saveWaterPointPhotos(point.key, uploaded, draft.previous);
    onSaved(point.key, saved);
    setDraft(null);
    setNotice("Фотографии водомата сохранены.");
  });
  return <div className="point-photo-editor">
    <label className="admin-upload">Выбрать фотографии
      <input type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={busy || entries.length >= MAX_WATER_POINT_PHOTOS} onChange={event => {
        const files = Array.from(event.currentTarget.files ?? []);
        event.currentTarget.value = "";
        void choose(files);
      }} />
    </label>
    {entries.length ? <div className="admin-photo-list">
      {entries.map((src, index) => <div key={index}>
        <img src={src} alt={`Фото водомата ${index + 1}`} loading="lazy" />
        <button type="button" aria-label={`Удалить фото ${index + 1}`} disabled={busy} onClick={() => change(entries.filter((_, i) => i !== index))}><X size={14} /></button>
      </div>)}
    </div> : <p className="admin-empty">У этой точки пока нет фотографий.</p>}
    {error && <p className="partner-admin-error" role="alert">{error}</p>}
    {notice && <p className="partner-admin-notice" role="status">{notice}</p>}
    <div className="point-photo-editor-actions">
      <button type="button" className="button button-primary" disabled={busy || !draft} onClick={() => void save()}><Check size={16} /> {busy ? "Обрабатываем…" : "Сохранить фото"}</button>
      {draft && <button type="button" className="text-button" disabled={busy} onClick={() => { setDraft(null); setError(""); setNotice(""); }}>Отменить изменения</button>}
    </div>
  </div>;
}

export default function WaterPointPhotosAdmin({ points, photosByPoint, onSaved, ready, unavailable }: AdminProps) {
  const [expanded, setExpanded] = useState<WaterPointPhotoKey | null>(null);
  const [busy, setBusy] = useState(false);
  return <section className="admin-orders-panel" aria-label="Фотографии водоматов">
    <div className="admin-panel-head"><strong>Фотографии водоматов</strong></div>
    <p className="partner-admin-intro">Откройте нужную карточку, добавьте или удалите снимки и нажмите «Сохранить фото». Фотографии сжимаются автоматически.</p>
    {unavailable ? <p className="partner-admin-error" role="status">Список фотографий недоступен. Сайт повторит загрузку автоматически.</p> : !ready && <p className="admin-empty" role="status">Ждём список сохранённых фотографий.</p>}
    {points.map(point => {
      const photos = photosByPoint[point.key] ?? NO_POINT_PHOTOS;
      const open = expanded === point.key;
      const id = `point-photo-${point.key}`;
      return <article className="point-photo-admin-card" key={point.key}>
        <button className="point-photo-admin-toggle" type="button" aria-controls={id} aria-expanded={open} disabled={busy} onClick={() => setExpanded(open ? null : point.key)}>
          <Camera size={16} aria-hidden="true" /><span><strong>{point.address}</strong><small>{point.landmark}</small></span><small>{photos.length} фото</small><ChevronDown size={16} aria-hidden="true" />
        </button>
        <div id={id} hidden={!open}>
          {open && ready && <WaterPointPhotoEditor point={point} photos={photos} onSaved={onSaved} onBusy={setBusy} />}
        </div>
      </article>;
    })}
  </section>;
}
