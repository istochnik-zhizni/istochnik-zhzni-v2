import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowRight, ChevronRight, MapPin, Pencil, Plus, Trash2, X } from "lucide-react";
import { compressPhoto, uploadPhoto } from "@/lib/sitePhotos";
import PhotoLightbox from "./PhotoLightbox";
import "./PartnerStoresPublic.css";

export type PartnerStore = {
  id: number;
  name: string;
  city: string;
  address: string;
  photoUrl?: string | null;
  latitude?: number | string | null;
  longitude?: number | string | null;
  mapLabel?: string | null;
};

type PartnerDraft = Omit<PartnerStore, "id">;

const emptyDraft: PartnerDraft = { name: "", city: "", address: "", photoUrl: "", latitude: "", longitude: "", mapLabel: "" };
const PHOTO_SEP = "|||";

const parsePhotos = (raw?: string | number | null): string[] =>
  typeof raw === "string" ? raw.split(PHOTO_SEP).map((s) => s.trim()).filter(Boolean) : [];

const hasCoordinates = (store: PartnerStore) =>
  Number.isFinite(Number(store.latitude)) && Number.isFinite(Number(store.longitude)) && store.latitude != null && store.longitude != null;

function PartnerMap({
  stores,
  selectedPoint,
  onSelectPoint,
  className = "",
}: {
  stores: PartnerStore[];
  selectedPoint?: { lat: number; lng: number } | null;
  onSelectPoint?: (lat: number, lng: number) => void;
  className?: string;
}) {
  const validStores = stores.filter(hasCoordinates);
  const activeLat = selectedPoint?.lat ?? (validStores.length ? Number(validStores.at(0)!.latitude) : 47.802894);
  const activeLng = selectedPoint?.lng ?? (validStores.length ? Number(validStores.at(0)!.longitude) : 29.005514);
  const delta = selectedPoint || validStores.length ? 0.012 : 0.16;
  const bbox = `${(activeLng - delta).toFixed(5)},${(activeLat - delta).toFixed(5)},${(activeLng + delta).toFixed(5)},${(activeLat + delta).toFixed(5)}`;
  const markerPart = selectedPoint || validStores.length ? `&marker=${activeLat.toFixed(6)},${activeLng.toFixed(6)}` : "";
  const osmBase = ["https://openstreetmap.org", "export", "embed.html"].join("/");
  const mapUrl = `${osmBase}?bbox=${bbox}&layer=mapnik${markerPart}`;

  const presets = [
    { label: "Ершово (Сакринна)", lat: 47.802894, lng: 29.005514 },
    { label: "Белочи", lat: 47.8936, lng: 28.9839 },
    { label: "Каменка", lat: 48.0322, lng: 28.6989 },
    { label: "Рыбница", lat: 47.7681, lng: 29.01 },
  ];

  return (
    <div className={`partner-map-shell ${className}`} style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
      {onSelectPoint && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", alignItems: "center" }}>
          <span style={{ fontSize: "12px", color: "#475569" }}>Быстрый выбор центра:</span>
          {presets.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => onSelectPoint(p.lat, p.lng)}
              style={{
                fontSize: "12px",
                padding: "4px 10px",
                borderRadius: "999px",
                border: "1px solid #cbd5e1",
                background: "#f8fafc",
                cursor: "pointer",
              }}
            >
              {p.label}
            </button>
          ))}
          <a
            href={["https://yandex.ru", "maps", "?pt=" + activeLng + "," + activeLat + "&z=16&l=map"].join("/")}
            target="_blank"
            rel="noreferrer"
            style={{ fontSize: "12px", color: "#0284c7", marginLeft: "auto" }}
          >
            Точные координаты на Яндекс Карте ↗
          </a>
        </div>
      )}
      <iframe
        title="Карта магазинов-партнёров"
        src={mapUrl}
        style={{ width: "100%", height: onSelectPoint ? "250px" : "340px", border: 0, borderRadius: "16px" }}
        loading="lazy"
      />
    </div>
  );
}
const LOCAL_PARTNERS_KEY = "istochnik_partner_stores_v1";

const readLocalStores = (): PartnerStore[] => {
  try {
    const raw = window.localStorage.getItem(LOCAL_PARTNERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const writeLocalStores = (items: PartnerStore[]) => {
  try {
    window.localStorage.setItem(LOCAL_PARTNERS_KEY, JSON.stringify(items));
  } catch {
  }
};

// Display-only cleanup: never write the shortened address back to a store.
export function cleanPartnerAddress(address: string, city = ""): string {
  const normalize = (value: string) => value.toLocaleLowerCase().replace(/^(?:г\.|с\.|город|село)\s*/u, "").trim();
  return address
    .split(/unit[aă]țile\s+administrativ-teritoriale/i)[0]
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part && !/^(?:(?:Нистрения|Приднестровье|Придністров['’]я|Transnistria)(?:\s*\/.*)?|MD[-\s]?\d+|Moldova|Republica Moldova|Republic of Moldova|Молдова|Республика Молдова)$/iu.test(part))
    .filter((part) => !city.trim() || normalize(part) !== normalize(city))
    .join(", ")
    .replace(/[,;\s]+$/u, "")
    .trim();
}

// Public validation is intentionally separate from the unchanged admin helper.
export function getPartnerCoordinates(store: PartnerStore): { lat: number; lng: number } | null {
  if (store.latitude == null || store.longitude == null || String(store.latitude).trim() === "" || String(store.longitude).trim() === "") return null;
  const lat = Number(store.latitude);
  const lng = Number(store.longitude);
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}

type PublicMapFrame = { url: string; lat: number; lng: number };
function PublicPartnerMap({ point }: { point: { lat: number; lng: number } | null }) {
  const lat = point?.lat ?? 47.802894;
  const lng = point?.lng ?? 29.005514;
  const delta = point ? 0.012 : 0.16;
  const bbox = `${(lng - delta).toFixed(5)},${(lat - delta).toFixed(5)},${(lng + delta).toFixed(5)},${(lat + delta).toFixed(5)}`;
  const url = `https://openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik${point ? `&marker=${lat.toFixed(6)},${lng.toFixed(6)}` : ""}`;
  const [frames, setFrames] = useState<PublicMapFrame[]>([{ url, lat, lng }]);
  const [visibleUrl, setVisibleUrl] = useState(url);
  const [loading, setLoading] = useState(true);
  const latestUrl = useRef(url);

  useEffect(() => {
    if (latestUrl.current === url) return;
    latestUrl.current = url;
    if (url === visibleUrl) {
      setFrames((current) => current.filter((frame) => frame.url === url));
      setLoading(false);
      return;
    }
    setLoading(true);
    // Keep the last displayed map until the new target is loaded. No remote JS.
    setFrames((current) => [...current.filter((frame) => frame.url === visibleUrl), { url, lat, lng }]);
  }, [url, lat, lng, visibleUrl]);

  const previous = frames[0];
  const target = frames[frames.length - 1];
  const dx = Math.sign(target.lng - previous.lng) * 28;
  const dy = Math.sign(previous.lat - target.lat) * 20;
  return (
    <div className="partner-target-map" aria-busy={loading}>
      {frames.map((frame) => {
        const visible = frame.url === visibleUrl;
        const outgoing = visibleUrl === target.url && frame.url !== target.url;
        return <iframe
          key={frame.url}
          title={visible ? "Карта выбранного магазина-партнёра" : "Загрузка карты магазина-партнёра"}
          src={frame.url}
          className={`partner-map-frame${visible ? " is-visible" : ""}`}
          style={{ transform: visible ? "translate(0, 0)" : `translate(${outgoing ? -dx : dx}px, ${outgoing ? -dy : dy}px)` }}
          aria-hidden={!visible}
          tabIndex={visible ? 0 : -1}
          onLoad={() => {
            if (latestUrl.current !== frame.url) return;
            // Two paints ensure a cached iframe also gets the entrance transition.
            requestAnimationFrame(() => requestAnimationFrame(() => {
              if (latestUrl.current === frame.url) { setVisibleUrl(frame.url); setLoading(false); }
            }));
          }}
        />;
      })}
      {loading && <span className="partner-map-loading" role="status">Загружаем карту…</span>}
    </div>
  );
}

export function PartnerStoresPublicSection() {
  const [stores, setStores] = useState<PartnerStore[]>(() => readLocalStores());
  const [loaded, setLoaded] = useState(false);
  const [activeStoreId, setActiveStoreId] = useState<number | null>(null);
  const [lightbox, setLightbox] = useState<{ photos: string[]; title: string; initialIndex: number } | null>(null);
  const [mapPoint, setMapPoint] = useState<{ lat: number; lng: number } | null>(null);

  useEffect(() => {
    let alive = true;
    const sync = () => {
      if (alive) setStores(readLocalStores());
    };
    window.addEventListener("storage", sync);
    window.addEventListener("istochnik-partners-updated", sync);
    fetch("/api/partners")
      .then((response) => (response.ok ? (response.json() as Promise<PartnerStore[]>) : null))
      .then((data) => {
        if (alive && Array.isArray(data)) {
          setStores(data);
          writeLocalStores(data);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (alive) setLoaded(true);
      });
    const timer = window.setInterval(() => { void fetch("/api/partners").then((response) => response.ok ? response.json() : null).then((data) => { if (alive && Array.isArray(data)) { setStores(data); writeLocalStores(data); } }).catch(() => undefined); }, 15000);
    return () => {
      window.clearInterval(timer);
      alive = false;
      window.removeEventListener("storage", sync);
      window.removeEventListener("istochnik-partners-updated", sync);
    };
  }, []);

  const activeStore = stores.find((item) => item.id === activeStoreId) ?? stores[0] ?? null;
  const activeCoordinates = activeStore ? getPartnerCoordinates(activeStore) : null;
  const lat = activeCoordinates?.lat;
  const lng = activeCoordinates?.lng;
  useEffect(() => {
    if (lat !== undefined && lng !== undefined) setMapPoint({ lat, lng });
  }, [lat, lng]);
  const photos = parsePhotos(activeStore?.photoUrl);
  const navHref = activeStore ? activeCoordinates
    ? ["https://yandex.ru", "maps", "?pt=" + activeCoordinates.lng + "," + activeCoordinates.lat + "&z=17&l=map"].join("/")
    : ["https://yandex.ru", "maps", "?text=" + encodeURIComponent(activeStore.city + ", " + activeStore.address)].join("/")
    : "";

  return (
    <div className="partner-directory partner-public-directory">
      <div className="partner-directory-heading">
        <div>
          <span className="section-kicker">Наши партнёры</span>
          <h3>Магазины-партнёры</h3>
          <p>Выберите магазин, чтобы увидеть его на карте и посмотреть фотографии.</p>
        </div>
        <span className="partner-region-label"><MapPin size={15} /> {stores.length ? `${stores.length} точек` : "Наши партнёры"}</span>
      </div>
      <div className="partner-public-layout">
        <div className="partner-compact-list">
          <div className="partner-list-heading"><strong>Магазины-партнёры</strong><span>{stores.length}</span></div>
          {stores.length ? <ol className="partner-list-scroll" aria-label="Выберите магазин-партнёр">
            {stores.map((store, index) => <li key={store.id}>
              <button
                type="button"
                className={`partner-list-row${activeStore?.id === store.id ? " is-selected" : ""}`}
                aria-pressed={activeStore?.id === store.id}
                aria-controls="partner-selected-card"
                onClick={() => setActiveStoreId(store.id)}
              >
                <span className="partner-list-number">{String(index + 1).padStart(2, "0")}</span>
                <span className="partner-list-copy"><strong>{store.name}</strong><small>{store.city}</small><span>{cleanPartnerAddress(store.address, store.city) || "Адрес уточняется"}</span></span>
                <ChevronRight size={16} aria-hidden="true" />
              </button>
            </li>)}
          </ol> : <p className="partner-list-empty">{loaded ? "Список магазинов-партнёров обновляется." : "Загружаем магазины…"}</p>}
        </div>
        <div className="partner-map-and-card">
          <div className="partner-public-map"><PublicPartnerMap point={mapPoint} /></div>
          {activeStore && <article className="partner-store-card partner-selected-card" id="partner-selected-card" aria-label={`Выбранный магазин: ${activeStore.name}`}>
            <div className="partner-store-copy">
              <span className="section-kicker">{activeStore.city}</span>
              <h4>{activeStore.name}</h4>
              <p>{cleanPartnerAddress(activeStore.address, activeStore.city) || "Адрес уточняется"}</p>
              {!activeCoordinates && <p className="partner-coordinate-notice" role="status">Координаты магазина пока не указаны. Используйте поиск по адресу.</p>}
              {photos.length ? <div className="partner-selected-photos">
                {photos.map((src, index) => <button type="button" key={`${index}-${src}`} className="partner-photo-button" onClick={() => setLightbox({ photos, title: activeStore.name, initialIndex: index })} aria-label={`Открыть фото ${index + 1} магазина ${activeStore.name}`}>
                  <img src={src} alt={`${activeStore.name} — фото ${index + 1}`} loading="lazy" />
                  <span>Фото {index + 1} · Увеличить</span>
                </button>)}
              </div> : <p className="partner-no-photos">Фотографии магазина пока не добавлены.</p>}
              <a href={navHref} target="_blank" rel="noreferrer" className="button button-primary partner-route-link">Открыть на карте <ArrowRight size={14} /></a>
            </div>
          </article>}
        </div>
      </div>
      {lightbox && <PhotoLightbox {...lightbox} onClose={() => setLightbox(null)} />}
    </div>
  );
}

export function PartnerStoresAdminPanel() {
  const [stores, setStores] = useState<PartnerStore[]>(() => readLocalStores());
  const [draft, setDraft] = useState<PartnerDraft>(emptyDraft);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [processingPhotos, setProcessingPhotos] = useState(false);
  // Synchronous guards also cover clicks before React commits the disabled state.
  const busyRef = useRef(false);
  const processingPhotosRef = useRef(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [geocoding, setGeocoding] = useState(false);

  const loadStores = useCallback(async () => {
    try {
      const response = await fetch("/api/admin/partners");
      if (response.ok) {
        const serverItems = (await response.json()) as PartnerStore[];
        if (Array.isArray(serverItems)) {
          setStores(serverItems);
          writeLocalStores(serverItems);
        }
      }
    } catch {
    }
  }, []);

  useEffect(() => {
    void loadStores();
  }, [loadStores]);

  const selectMapPoint = useCallback((lat: number, lng: number) => {
    setDraft((current) => ({
      ...current,
      latitude: lat.toFixed(6),
      longitude: lng.toFixed(6),
      mapLabel: current.mapLabel || (lat.toFixed(5) + ", " + lng.toFixed(5)),
    }));
  }, []);

  const update = (key: keyof PartnerDraft, value: string) => setDraft((current) => ({ ...current, [key]: value }));
  const geocodeAddress = async () => {
    const query = [draft.city, draft.address].filter(Boolean).join(", ").trim();
    if (!query) { setError("Сначала укажите населённый пункт и адрес."); return; }
    setGeocoding(true); setError("");
    try {
      const response = await fetch(`/api/geocode?address=${encodeURIComponent(query)}`);
      const result = await response.json().catch(() => ({})) as { latitude?: number; longitude?: number; label?: string; error?: string };
      if (!response.ok || !Number.isFinite(Number(result.latitude)) || !Number.isFinite(Number(result.longitude))) throw new Error(result.error ?? "Координаты не найдены");
      setDraft((current) => ({ ...current, latitude: Number(result.latitude).toFixed(7), longitude: Number(result.longitude).toFixed(7), mapLabel: result.label ?? current.mapLabel }));
      setNotice("Координаты найдены автоматически. При необходимости поправьте их вручную.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Не удалось найти координаты."); }
    finally { setGeocoding(false); }
  };


  const editStore = (store: PartnerStore) => {
    if (busyRef.current || processingPhotosRef.current) return;
    setEditingId(store.id);
    setDraft({
      name: store.name,
      city: store.city,
      address: store.address,
      photoUrl: parsePhotos(store.photoUrl).slice(0, 2).join(PHOTO_SEP),
      latitude: store.latitude == null ? "" : String(store.latitude),
      longitude: store.longitude == null ? "" : String(store.longitude),
      mapLabel: store.mapLabel ?? "",
    });
    setError("");
    setNotice("");
  };

  const clearForm = () => {
    if (busyRef.current || processingPhotosRef.current) return;
    setEditingId(null);
    setDraft(emptyDraft);
    setError("");
    setNotice("");
  };

  const selectPhotos = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0 || busyRef.current || processingPhotosRef.current) return;
    const existing = parsePhotos(draft.photoUrl).slice(0, 2);
    const capacity = existing.length === 2 ? 2 : 2 - existing.length;
    const selectedFiles = Array.from(fileList);
    const files = selectedFiles.slice(0, capacity);
    processingPhotosRef.current = true;
    setProcessingPhotos(true);
    try {
      setError("");
      const compressed: string[] = [];
      for (const file of files) compressed.push(await compressPhoto(file));
      // At capacity, selection explicitly replaces the first one or both slots.
      const merged = existing.length === 2
        ? [...compressed, ...existing.slice(compressed.length)]
        : [...existing, ...compressed];
      setDraft((current) => ({ ...current, photoUrl: merged.join(PHOTO_SEP) }));
      setNotice(selectedFiles.length > files.length ? "Можно добавить не более 2 фотографий. Лишние файлы не выбраны." : "");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Не удалось обработать фотографию.");
    } finally {
      processingPhotosRef.current = false;
      setProcessingPhotos(false);
    }
  };

  const removePhotoAt = (index: number) => {
    if (busyRef.current || processingPhotosRef.current) return;
    const next = parsePhotos(draft.photoUrl).filter((_, idx) => idx !== index);
    update("photoUrl", next.join(PHOTO_SEP));
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busyRef.current || processingPhotosRef.current || geocoding) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    const latitude = draft.latitude === "" ? null : Number(draft.latitude);
    const longitude = draft.longitude === "" ? null : Number(draft.longitude);
    if (latitude == null || longitude == null || !Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      setError("Выберите точку на карте или укажите обе координаты.");
      busyRef.current = false;
      setBusy(false);
      return;
    }
    try {
      const photos = parsePhotos(draft.photoUrl).slice(0, 2);
      // Existing URLs are returned without network. Only data URLs are sent as binary,
      // one at a time; do not write partner fields until every photo has uploaded.
      for (let index = 0; index < photos.length; index++) {
        photos[index] = await uploadPhoto(photos[index]);
        // Keep successful upload references for retries if a later file/field save fails.
        setDraft((current) => ({ ...current, photoUrl: photos.join(PHOTO_SEP) }));
      }
      const savedDraft = { ...draft, photoUrl: photos.join(PHOTO_SEP), latitude, longitude };
      const response = await fetch(editingId ? ("/api/admin/partners/" + editingId) : "/api/admin/partners", {
        method: editingId ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(savedDraft),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof result?.error === "string" ? result.error : "Не удалось сохранить магазин-партнёр.");
      const successNotice = editingId ? "Изменения сохранены." : "Магазин-партнёр добавлен на сайт.";
      // A successful field response is final even if the subsequent refresh fails.
      const savedId = editingId ?? Number(result?.id);
      if (Number.isInteger(savedId) && savedId > 0) {
        const savedStore: PartnerStore = { ...savedDraft, id: savedId };
        const localItems = stores.some((store) => store.id === savedId)
          ? stores.map((store) => store.id === savedId ? savedStore : store)
          : [...stores, savedStore];
        setStores(localItems);
        writeLocalStores(localItems);
        window.dispatchEvent(new Event("istochnik-partners-updated"));
      }
      setNotice(successNotice);
      setEditingId(null);
      setDraft(emptyDraft);
      try {
        const refreshed = await fetch("/api/partners");
        if (!refreshed.ok) throw new Error();
        const serverItems: unknown = await refreshed.json();
        if (!Array.isArray(serverItems)) throw new Error();
        writeLocalStores(serverItems);
        setStores(serverItems);
        window.dispatchEvent(new Event("istochnik-partners-updated"));
      } catch {
        setNotice(successNotice + " Список не удалось обновить. Нажмите «Обновить» позже; повторно сохранять не нужно.");
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Не удалось сохранить магазин-партнёр.");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const removeStore = async (store: PartnerStore) => {
    if (!window.confirm("Удалить магазин " + store.name + "?")) return;
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/admin/partners/" + store.id, { method: "DELETE" });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Не удалось удалить магазин.");
      const refreshed = await fetch("/api/partners");
      const serverItems = await refreshed.json();
      if (!refreshed.ok || !Array.isArray(serverItems)) throw new Error("Магазин удалён, но список не удалось обновить.");
      writeLocalStores(serverItems);
      setStores(serverItems);
      window.dispatchEvent(new Event("istochnik-partners-updated"));
      if (editingId === store.id) clearForm();
      setNotice("Магазин удалён.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Не удалось удалить магазин.");
    }
  };

  const draftPhotos = parsePhotos(draft.photoUrl);
  const selectedPoint =
    draft.latitude !== "" &&
    draft.longitude !== "" &&
    Number.isFinite(Number(draft.latitude)) &&
    Number.isFinite(Number(draft.longitude))
      ? { lat: Number(draft.latitude), lng: Number(draft.longitude) }
      : null;

  return (
    <section className="partner-admin-panel">
      <div className="admin-panel-head">
        <strong>Магазины-партнёры</strong>
        <button className="text-button" type="button" onClick={() => void loadStores()}>
          Обновить <ArrowRight size={14} />
        </button>
      </div>
      <p className="partner-admin-intro">
        Добавляйте и редактируйте реальные магазины. Нажмите на нужное место на карте ниже, чтобы координаты заполнились автоматически.
      </p>
      {error && (
        <p className="partner-admin-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="partner-admin-notice" role="status">
          {notice}
        </p>
      )}
      <form className="partner-admin-form" onSubmit={submit}>
        <fieldset disabled={busy || processingPhotos} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
        <div className="partner-form-grid">
          <label className="admin-field">
            <span>Название магазина</span>
            <input
              required
              maxLength={255}
              value={draft.name}
              onChange={(event) => update("name", event.target.value)}
              placeholder="Например, Сакринна"
            />
          </label>
          <label className="admin-field">
            <span>Село / город</span>
            <input
              required
              maxLength={160}
              value={draft.city}
              onChange={(event) => update("city", event.target.value)}
              placeholder="Ержово, Белочи, Каменка..."
            />
          </label>
          <label className="admin-field partner-form-wide">
            <span>Адрес</span>
            <input
              required
              maxLength={500}
              value={draft.address}
              onChange={(event) => update("address", event.target.value)}
              onBlur={() => { if (draft.city.trim() && draft.address.trim() && !draft.latitude && !draft.longitude) void geocodeAddress(); }}
              placeholder="Улица, номер дома, ориентир"
            />
          </label>
          <label className="admin-field">
            <span>Широта</span>
            <input
             type="number"
              step="any"
              min="-90"
              max="90"
              value={draft.latitude ?? ""}
              onChange={(event) => update("latitude", event.target.value)}
              placeholder="Кликните на карту"
            />
          </label>
          <label className="admin-field">
            <span>Долгота</span>
            <input
              type="number"
              step="any"
              min="-180"
              max="180"
              value={draft.longitude ?? ""}
              onChange={(event) => update("longitude", event.target.value)}
              placeholder="Кликните на карту"
            />
          </label>
          <label className="admin-field partner-form-wide">
            <span>Метка на карте</span>
            <input
              maxLength={255}
              value={draft.mapLabel ?? ""}
              onChange={(event) => update("mapLabel", event.target.value)}
              placeholder="Короткий ориентир (необязательно)"
            />
          </label>
        </div>
        <label className="partner-photo-upload">
          <span>{processingPhotos ? "Обрабатываем фотографии…" : draftPhotos.length === 2 ? "Заменить первое фото (или оба при выборе двух файлов) — 2/2" : draftPhotos.length ? `Добавить ещё фото (${draftPhotos.length}/2)` : "Загрузить фото магазина и бочки (до 2 шт.)"}</span>
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            onChange={(event) => {
              void selectPhotos(event.target.files);
              event.target.value = "";
            }}
          />
        </label>
        {draftPhotos.length > 0 && (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(110px, 1fr))", gap: "8px", marginTop: "8px" }}>
            {draftPhotos.map((src, idx) => (
              <div key={idx} className="partner-photo-preview" style={{ position: "relative" }}>
                <img src={src} alt={`Фото точки ${idx + 1}`} />
                <button className="text-button" type="button" onClick={() => removePhotoAt(idx)}>
                  <X size={14} /> Удалить
                </button>
              </div>
            ))}
          </div>
        )}
        <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}><button className="button button-ghost" type="button" onClick={() => void geocodeAddress()} disabled={geocoding}>{geocoding ? "Ищем координаты…" : "Определить координаты по адресу"}</button><small style={{ color: "#64748b" }}>После автопоиска координаты можно скорректировать вручную.</small></div>
        <PartnerMap stores={stores} selectedPoint={selectedPoint} onSelectPoint={selectMapPoint} />
        <div className="partner-form-actions">
          <button className="button button-primary" type="submit" disabled={busy || processingPhotos || geocoding}>
            {busy ? "Сохраняем…" : processingPhotos ? "Обрабатываем фото…" : editingId ? (
              "Сохранить изменения"
            ) : (
              <>
                <Plus size={15} /> Добавить магазин
              </>
            )}
          </button>
          {editingId && (
            <button className="button button-ghost" type="button" onClick={clearForm}>
              Отмена
            </button>
          )}
        </div>
        </fieldset>
      </form>
      <div className="partner-admin-list">
        <h3>Точки на сайте ({stores.length})</h3>
        {stores.length === 0 ? (
          <p className="admin-empty-state">Пока нет добавленных магазинов. Начните с точек в Ержово, Белочах и Каменке.</p>
        ) : (
          stores.map((store) => {
            const firstPhoto = parsePhotos(store.photoUrl).at(0);
            return (
              <article className="partner-admin-row" key={store.id}>
                {firstPhoto ? (
                  <img src={firstPhoto} alt="" />
                ) : (
                  <div className="partner-admin-thumb">
                    <MapPin size={18} />
                  </div>
                )}
                <div className="partner-admin-row-copy">
                  <strong>{store.name}</strong>
                  <span>
                    {store.city} · {store.address}
                  </span>
                  <small>{hasCoordinates(store) ? `${store.latitude}, ${store.longitude}` : "Координаты не заданы"}</small>
                </div>
                <div className="partner-admin-row-actions">
                  <button
                    className="text-button"
                    type="button"
                    disabled={busy || processingPhotos}
                    onClick={() => editStore(store)}
                    aria-label={`Редактировать ${store.name}`}
                  >
                    <Pencil size={15} /> Редактировать
                  </button>
                  <button
                    className="text-button danger"
                    type="button"
                    disabled={busy || processingPhotos}
                    onClick={() => void removeStore(store)}
                    aria-label={`Удалить ${store.name}`}
                  >
                    <Trash2 size={15} /> Удалить
                  </button>
                </div>
              </article>
            );
          })
        )}
      </div>
    </section>
  );
} 
