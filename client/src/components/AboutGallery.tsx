import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { getAboutGallery, type GalleryPhoto } from "@/lib/aboutGallery";

export default function AboutGallery() {
  const [photos, setPhotos] = useState<GalleryPhoto[]>([]);
  const [missing, setMissing] = useState<Set<number>>(() => new Set());
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void getAboutGallery(controller.signal).then(items => {
      if (!controller.signal.aborted) setPhotos(items);
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, []);

  const available = photos.flatMap((_, index) => missing.has(index) ? [] : [index]);
  const markMissing = (index: number) => {
    setMissing(current => new Set(current).add(index));
    setSelected(current => current === index ? null : current);
  };
  const move = (direction: number) => {
    if (selected !== null && available.length) {
      setSelected(available[(available.indexOf(selected) + direction + available.length) % available.length]);
    }
  };

  return (
    <>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "12px", marginTop: "18px" }}>
        {available.map(index => (
          <button key={photos[index].id} type="button" onClick={() => setSelected(index)}
            style={{ display: "block", padding: 0, background: "transparent", cursor: "pointer", borderRadius: "12px", overflow: "hidden", border: "1px solid rgba(15, 23, 42, 0.12)" }}>
            <img src={photos[index].url} alt={`Источник жизни — фото ${index + 1}`} loading="lazy" onError={() => markMissing(index)}
              style={{ width: "100%", height: "190px", objectFit: "cover", display: "block" }} />
          </button>
        ))}
        {!available.length && <p role="status" className="partner-copy" style={{ gridColumn: "1 / -1" }}>
          {loading ? "Загружаем фотографии цеха…" : failed ? "Не удалось загрузить фотографии цеха. Попробуйте открыть окно ещё раз." : "Оригинальные фотографии цеха пока недоступны."}
        </p>}
      </div>
      {selected !== null && available.includes(selected) && (
        <div className="modal-backdrop" style={{ zIndex: 1200, background: "rgba(2, 6, 23, 0.92)", flexDirection: "column", gap: "14px", padding: "16px" }} onClick={() => setSelected(null)}>
          <button type="button" aria-label="Закрыть фото" onClick={() => setSelected(null)} style={{ position: "fixed", top: "16px", right: "16px", width: "44px", height: "44px", borderRadius: "999px", border: "1px solid rgba(255,255,255,0.3)", background: "rgba(15,23,42,0.85)", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", zIndex: 1210 }}><X size={24} /></button>
          <div onClick={event => event.stopPropagation()} style={{ maxWidth: "94vw", maxHeight: "74vh", display: "flex", alignItems: "center", justifyContent: "center" }}>
            <img src={photos[selected].url} alt={`Фото ${selected + 1}`} onError={() => markMissing(selected)} style={{ maxWidth: "94vw", maxHeight: "74vh", objectFit: "contain", borderRadius: "12px" }} />
          </div>
          <div onClick={event => event.stopPropagation()} style={{ display: "flex", alignItems: "center", gap: "14px", color: "#fff" }}>
            <button type="button" onClick={() => move(-1)} style={{ padding: "10px 18px", borderRadius: "999px", border: "1px solid rgba(255,255,255,0.35)", background: "rgba(255,255,255,0.14)", color: "#fff", fontWeight: 600, cursor: "pointer" }}>‹ Назад</button>
            <span style={{ fontSize: "14px", fontWeight: 600 }}>{available.indexOf(selected) + 1} / {available.length}</span>
            <button type="button" onClick={() => move(1)} style={{ padding: "10px 18px", borderRadius: "999px", border: "1px solid rgba(255,255,255,0.35)", background: "rgba(255,255,255,0.14)", color: "#fff", fontWeight: 600, cursor: "pointer" }}>Вперёд ›</button>
          </div>
        </div>
      )}
    </>
  );
}
