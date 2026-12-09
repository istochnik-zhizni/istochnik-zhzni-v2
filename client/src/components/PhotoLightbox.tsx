import { useEffect, useRef, useState } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { Dialog, DialogOverlay, DialogPortal, DialogTitle } from "@/components/ui/dialog";
import "./PhotoLightbox.css";

export type PhotoLightboxProps = {
  photos: string[];
  title: string;
  initialIndex?: number;
  onClose: () => void;
};

const clampIndex = (index: number, count: number) =>
  Math.min(Math.max(Number.isFinite(index) ? Math.trunc(index) : 0, 0), Math.max(count - 1, 0));

export default function PhotoLightbox({ photos, title, initialIndex = 0, onClose }: PhotoLightboxProps) {
  const [index, setIndex] = useState(() => clampIndex(initialIndex, photos.length));
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const returnFocusRef = useRef(typeof document !== "undefined" ? document.activeElement : null);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const activeIndex = clampIndex(index, photos.length);
  const src = photos[activeIndex];

  useEffect(() => {
    setIndex(clampIndex(initialIndex, photos.length));
  }, [initialIndex, title]);
  useEffect(() => {
    setIndex((current) => clampIndex(current, photos.length));
  }, [photos.length]);

  const move = (direction: number) => {
    if (photos.length > 1) setIndex((current) => (clampIndex(current, photos.length) + direction + photos.length) % photos.length);
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogPortal>
        <DialogOverlay className="photo-lightbox-backdrop" />
        <DialogPrimitive.Content
          className="photo-lightbox"
          aria-describedby={undefined}
          onOpenAutoFocus={(event) => { event.preventDefault(); closeRef.current?.focus(); }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            const target = returnFocusRef.current;
            if (target instanceof HTMLElement && target.isConnected) target.focus();
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
              event.preventDefault();
              move(event.key === "ArrowLeft" ? -1 : 1);
            }
          }}
        >
          <header className="photo-lightbox-header">
            <DialogTitle className="photo-lightbox-title">{title}</DialogTitle>
            <DialogPrimitive.Close ref={closeRef} className="photo-lightbox-control photo-lightbox-close" aria-label="Закрыть фотографии">
              <X size={30} aria-hidden="true" />
            </DialogPrimitive.Close>
          </header>
          <div
            className="photo-lightbox-stage"
            onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}
            onTouchStart={(event) => {
              const touch = event.touches[0];
              touchStartRef.current = event.touches.length === 1 ? { x: touch.clientX, y: touch.clientY } : null;
            }}
            onTouchEnd={(event) => {
              const start = touchStartRef.current;
              touchStartRef.current = null;
              const touch = event.changedTouches[0];
              if (!start || !touch) return;
              const dx = touch.clientX - start.x;
              const dy = touch.clientY - start.y;
              if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.25) move(dx < 0 ? 1 : -1);
            }}
            onTouchCancel={() => { touchStartRef.current = null; }}
          >
            {src && failedSrc !== src ? (
              <img key={src} src={src} alt={`${title} — фото ${activeIndex + 1}`} draggable={false} onError={() => setFailedSrc(src)} />
            ) : (
              <p className="photo-lightbox-error" role="status">{src ? "Не удалось загрузить фотографию." : "Фотографии пока не добавлены."}</p>
            )}
            {photos.length > 1 && <>
              <button type="button" className="photo-lightbox-control photo-lightbox-previous" onClick={() => move(-1)} aria-label="Предыдущее фото"><ChevronLeft size={30} aria-hidden="true" /></button>
              <button type="button" className="photo-lightbox-control photo-lightbox-next" onClick={() => move(1)} aria-label="Следующее фото"><ChevronRight size={30} aria-hidden="true" /></button>
            </>}
          </div>
          {photos.length > 0 && <p className="photo-lightbox-counter" aria-live="polite" aria-atomic="true">Фото {activeIndex + 1} из {photos.length}</p>}
        </DialogPrimitive.Content>
      </DialogPortal>
    </Dialog>
  );
}
