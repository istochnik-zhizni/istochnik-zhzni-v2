import { useEffect, useState } from "react";
import { X } from "lucide-react";

// Only original filenames; do not replace missing photos with unrelated images.
export const ABOUT_PHOTO_PATHS = [
  "/WhatsApp Image 2026-10-28 at 16.39.46.jpeg",
  "/WhatsApp Image 2026-10-30 at 15.45.37.jpeg",
  "/WhatsApp Image 2026-10-30 at 17.53.30.jpeg",
  "/WhatsApp Image 2026-11-03 at 17.12.57.jpeg",
  "/WhatsApp Image 2026-11-05 at 15.35.54.jpeg",
  "/WhatsApp Image 2026-11-05 at 15.35.55.jpeg",
  "/WhatsApp Image 2026-11-19 at 17.56.02.jpeg",
  "/WhatsApp Image 2026-11-26 at 16.12.21.jpeg",
  "/WhatsApp Image 2026-11-26 at 16.12.33.jpeg",
  "/78eb4c62-3ac1-4462-aef3-5727d57be8bf.png",
] as const;

type PhotoStatus = "loading" | "loaded" | "missing";

export default function AboutGallery() {
  const [statuses, setStatuses] = useState<PhotoStatus[]>(() => ABOUT_PHOTO_PATHS.map(() => "loading"));
  const [selected, setSelected] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    const images = ABOUT_PHOTO_PATHS.map((path, index) => {
      const image = new Image();
      const finish = (status: PhotoStatus) => {
        if (active) setStatuses(current => current.map((value, i) => i === index ? status : value));
      };
      image.onload = () => finish(image.naturalWidth > 0 ? "loaded" : "missing");
      image.onerror = () => finish("missing");
      image.src = encodeURI(path);
      return image;
    });
    return () => {
      active = false;
      images.forEach(image => { image.onload = null; image.onerror = null; });
    };
  }, []);

  const available = ABOUT_PHOTO_PATHS.flatMap((_, index) => statuses[index] === "loaded" ? [index] : []);
  const loading = statuses.includes("loading");
  const markMissing = (index: number) => {
    setStatuses(current => current.map((value, i) => i === index ? "missing" : value));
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
          <button key={ABOUT_PHOTO_PATHS[index]} type="button" onClick={() => setSelected(index)}
            style={{ display: "block", padding: 0, background: "transparent", cursor: "pointer", borderRadius: "12px", overflow: "hidden", border: "1px solid rgba(15, 23, 42, 0.12)" }}>
            <img src={encodeURI(ABOUT_PHOTO_PATHS[index])} alt={`Источник жизни — фото ${index + 1}`} loading="lazy" onError={() => markMissing(index)}
              style={{ width: "100%", height: "190px", objectFit: "cover", display: "block" }} />
          </button>
        ))}
        {!available.length && <p role="status" className="partner-copy" style={{ gridColumn: "1 / -1" }}>
          {loading ? "Загружаем фотографии цеха…" : "Оригинальные фотографии цеха пока недоступны."}
        </p>}
      </div>
      {selected !== null && statuses[selected] === "loaded" && (
        <div className="modal-backdrop" style={{ zIndex: 1200, background: "rgba(2, 6, 23, 0.92)", flexDirection: "column", gap: "14px", padding: "16px" }} onClick={() => setSelected(null)}>
          <button type="button" aria-label="Закрыть фото" onClick={() => setSelected(null)} style={{ position: "fixed", top: "16px", right: "16px", width: "44px", height: "44px", borderRadius: "999px", border: "1px solid rgba(255,255,255,0.3)", background: "rgba(15,23,42,0.85)", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", zIndex: 1210 }}><X size={24} /></button>
          <div onClick={event => event.stopPropagation()} style={{ maxWidth: "94vw", maxHeight: "74vh", display: "flex", alignItems: "center", justifyContent: "center" }}>
            <img src={encodeURI(ABOUT_PHOTO_PATHS[selected])} alt={`Фото ${selected + 1}`} onError={() => markMissing(selected)} style={{ maxWidth: "94vw", maxHeight: "74vh", objectFit: "contain", borderRadius: "12px" }} />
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
