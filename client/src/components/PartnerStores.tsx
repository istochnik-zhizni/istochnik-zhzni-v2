import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowRight, MapPin, Pencil, Plus, Trash2, X } from "lucide-react";
import { compressPhoto, uploadPhoto } from "@/lib/sitePhotos";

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

export function PartnerStoresPublicSection() {
  const [stores, setStores] = useState<PartnerStore[]>(() => readLocalStores());
  const [loaded, setLoaded] = useState(false);
  const [activeStoreId, setActiveStoreId] = useState<number | null>(null);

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

  const activeStore = stores.find((item) => item.id === activeStoreId) || null;

  return (
    <div className="partner-directory">
      <div className="partner-directory-heading">
        <div>
          <span className="section-kicker">Наши партнёры</span>
          <h3>Магазины-партнёры</h3>
          <p>Адреса, фотографии и расположение партнёрских точек.</p>
        </div>
        <span className="partner-region-label">
          <MapPin size={15} />{" "}
          {(() => {
            const cities = Array.from(new Set(stores.map((s) => s.city.trim()).filter(Boolean)));
            if (!cities.length) return "Ершово · Белочи · Каменка";
            return cities.length <= 4 ? cities.join(" · ") : (stores.length + " точек · " + cities.length + " нас. пунктов");
          })()}
        </span>
      </div>
      <div className="partner-public-map">
        <PartnerMap stores={stores} />
      </div>
      {stores.length ? (
        <div className="partner-store-grid">
          {stores.map((store) => {
            const photos = parsePhotos(store.photoUrl);
            const isOpen = activeStore?.id === store.id;
            const navHref = hasCoordinates(store)
              ? ["https://yandex.ru", "maps", "?pt=" + Number(store.longitude) + "," + Number(store.latitude) + "&z=17&l=map"].join("/")
              : ["https://yandex.ru", "maps", "?text=" + encodeURIComponent(store.city + ", " + store.address)].join("/");
            return (
              <article className="partner-store-card" key={store.id} style={{ cursor: "pointer" }} onClick={() => setActiveStoreId(isOpen ? null : store.id)}>
                <div className="partner-store-copy" style={{ width: "100%" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px" }}>
                    <span className="section-kicker">{store.city}</span>
                    <span style={{ fontSize: "12px", color: "#0284c7", fontWeight: 600 }}>
                      {isOpen ? "Скрыть фото ▲" : (photos.length ? ("Фото (" + photos.length + ") и карта ▼") : "Открыть карточку ▼")}
                    </span>
                  </div>
                  <h4>{store.name}</h4>
                  <p>{store.address}</p>
                  {store.mapLabel && <small>{store.mapLabel}</small>}

                  {isOpen && (
                    <div style={{ marginTop: "12px", paddingTop: "12px", borderTop: "1px solid #e2e8f0" }} onClick={(e) => e.stopPropagation()}>
                      {photos.length > 0 ? (
                        <div style={{ display: "grid", gridTemplateColumns: photos.length > 1 ? "repeat(2, 1fr)" : "1fr", gap: "8px", marginBottom: "12px" }}>
                          {photos.map((src, i) => (
                            <img key={i} src={src} alt={store.name + " — фото " + (i + 1)} loading="lazy" onClick={() => window.open(src, "_blank", "noopener,noreferrer")} style={{ width: "100%", height: "180px", objectFit: "cover", borderRadius: "10px", cursor: "zoom-in" }} />
                          ))}
                        </div>
                      ) : (
                        <p style={{ fontSize: "13px", color: "#64748b", marginBottom: "10px" }}>Фотографии магазина пока не добавлены.</p>
                      )}
                      <a href={navHref} target="_blank" rel="noreferrer" className="button button-primary" style={{ display: "inline-flex", alignItems: "center", gap: "6px", color: "#ffffff", fontWeight: 600 }}>
                        Открыть на карте <ArrowRight size={14} />
                      </a>
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      ) : loaded ? (
        <div className="partner-empty">Список магазинов-партнёров обновляется.</div>
      ) : null}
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
