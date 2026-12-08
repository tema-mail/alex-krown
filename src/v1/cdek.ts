/* СДЭК на сайте (владелец 08.12.2026 дал ключи и настройки прежней интеграции на Тильде).
   Город, пункты выдачи, цена и срок приходят от сервера магазина (/api/delivery/*), он ходит в СДЭК
   боевым договором бренда. Тариф – 136 «посылка склад-склад»: доставка только до пункта выдачи.
   Коробка и вес (1 кг, 40×30×10 см на позицию) заданы в настройках магазина, здесь их нет.
   Поиск города СДЭК ведёт по полному названию: «моск» не находит, «Москва» находит. */

export interface CdekCity {
  id: string;
  title: string;
  region: string;
}
export interface CdekPoint {
  code: string;
  address: string;
  work: string;
}
export interface CdekPrice {
  priceRub: number;
  daysMin: number;
  daysMax: number;
}

async function ask<T>(path: string, init?: RequestInit): Promise<T> {
  let r: Response;
  try {
    r = await fetch(path, { credentials: 'same-origin', ...init });
  } catch {
    throw new Error('Нет связи с магазином – проверьте интернет');
  }
  const data = (await r.json().catch(() => null)) as { message?: unknown } | null;
  if (!r.ok) throw new Error(r.status < 500 && typeof data?.message === 'string' && data.message ? data.message : 'СДЭК сейчас не отвечает – попробуйте позже');
  return data as T;
}

/** Города по названию (от 2 букв, название целиком). */
export async function cdekCities(q: string): Promise<CdekCity[]> {
  const r = await ask<{ locations?: CdekCity[] }>(`/api/delivery/locate?service=cdek&q=${encodeURIComponent(q)}`);
  return Array.isArray(r.locations) ? r.locations : [];
}

/** Пункты выдачи города. */
export async function cdekPoints(location: string): Promise<CdekPoint[]> {
  const r = await ask<{ points?: CdekPoint[] }>(`/api/delivery/points?service=cdek&location=${encodeURIComponent(location)}`);
  return Array.isArray(r.points) ? r.points : [];
}

/** Цена и срок до города. Наценка магазина (150 ₽) и порог бесплатной доставки – в настройках магазина на сервере
    (владелец 08.12.2026): одно число на витрине, в заказе и в платеже. Здесь цену не правим. */
export async function cdekQuote(location: string, qty: number): Promise<CdekPrice> {
  const r = await ask<CdekPrice>('/api/delivery/quote', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ service: 'cdek', location, qty: Math.min(Math.max(qty, 1), 99) }),
  });
  return { priceRub: Math.round(r.priceRub), daysMin: r.daysMin, daysMax: r.daysMax };
}

/** Срок словами: «4–5 дней» или «3 дня». */
export const cdekDays = (p: CdekPrice) => (p.daysMin === p.daysMax ? `${p.daysMin}` : `${p.daysMin}–${p.daysMax}`);
