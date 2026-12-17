// Admin-only in-memory history for the full orders endpoint. Never persist customer data.
export function parseAdminOrderId(value: string | null): number | null {
  if (!value || !/^[1-9]\d*$/.test(value)) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) ? id : null;
}

export function createAdminOrderTracker() {
  // Keep all observed IDs for this authenticated session, not just the current snapshot.
  // Inserts may become visible out of ID order; a high-water mark can miss those orders.
  const seen = new Set<number>();
  let loaded = false;
  return {
    collect<T extends { id: number }>(orders: readonly T[]): T[] {
      const fresh: T[] = [];
      for (const order of orders) {
        if (!Number.isSafeInteger(order.id) || order.id <= 0 || seen.has(order.id)) continue;
        seen.add(order.id);
        if (loaded) fresh.push(order);
      }
      // A successful empty initial snapshot is a baseline too.
      loaded = true;
      return fresh.sort((a, b) => b.id - a.id);
    },
    reset() { seen.clear(); loaded = false; },
  };
}

export function adminOrderNotification(order: { id: number; total: number }) {
  return {
    title: "Источник жизни — новый заказ",
    options: {
      body: `Заказ №${order.id} · ${Number(order.total).toLocaleString("ru-RU")} руб.`,
      tag: `istochnik-admin-order-${order.id}`,
    },
  };
}

export function readAdminAlertPreference(key: string, fallback = false): boolean {
  try {
    const saved = localStorage.getItem(key);
    return saved === null ? fallback : saved === "1";
  } catch { return fallback; }
}

export function saveAdminAlertPreference(key: string, enabled: boolean) {
  try { localStorage.setItem(key, enabled ? "1" : "0"); } catch { /* Optional device preference. */ }
}

export function adminOrderPhoneHref(phone?: string): string | null {
  if (!phone || !/^\+?[\d\s().-]+$/.test(phone.trim())) return null;
  const normalized = phone.trim().replace(/[\s().-]/g, "");
  return /^\+?\d{7,15}$/.test(normalized) ? `tel:${normalized}` : null;
}
