/* Сохранённый пункт выдачи СДЭК покупателя (владелец 15.12.2026: «после первого заказа предложи сохранить адрес и
   потом его автоматом ставь»). Адреса хранит сервер магазина в кабинете покупателя (/api/account/addresses, вход
   обязателен): пункт – kind "point", служба cdek, код пункта и его адрес. Номера города СДЭК в адресе нет – при
   подстановке город ищется по названию, а из одноимённых берётся тот, где есть этот пункт. */
import { cdekCities, cdekPoints, type CdekCity, type CdekPoint } from './cdek';

export interface SavedPoint {
  id: string;
  city: string;
  code: string;
  address: string;
}

interface AddressView {
  id: string;
  kind: 'courier' | 'point';
  city: string;
  street: string;
  point: { service: string; code: string; name: string } | null;
  isMain: boolean;
  lastUsedAt: string | null;
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(path, { credentials: 'same-origin', ...init });
  const data = (await r.json().catch(() => null)) as (T & { message?: unknown }) | null;
  if (!r.ok || !data) throw new Error(typeof data?.message === 'string' && data.message ? data.message : 'Кабинет не ответил');
  return data;
}

/** Пункт СДЭК для подстановки: основной, иначе последний сохранённый; нет – null. Ошибка – тоже null (заказ важнее). */
export async function savedCdekPoint(): Promise<SavedPoint | null> {
  try {
    const { addresses } = await call<{ addresses: AddressView[] }>('/api/account/addresses');
    const points = addresses.filter((a) => a.kind === 'point' && a.point?.service === 'cdek');
    const a = points.find((x) => x.isMain) ?? points[0];
    return a?.point ? { id: a.id, city: a.city, code: a.point.code.toUpperCase(), address: a.point.name } : null;
  } catch {
    return null;
  }
}

/** Сохранить пункт в кабинете (уже сохранённый тот же пункт – не дублируем). */
export async function saveCdekPoint(city: string, point: CdekPoint): Promise<void> {
  const { addresses } = await call<{ addresses: AddressView[] }>('/api/account/addresses');
  if (addresses.some((a) => a.kind === 'point' && a.point?.service === 'cdek' && a.point.code === point.code.toUpperCase())) return;
  await call('/api/account/addresses', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ kind: 'point', city, street: point.address.slice(0, 200), point: { service: 'cdek', code: point.code, name: point.address.slice(0, 300) } }),
  });
}

/** Город и пункт для сохранённого: из найденных по названию городов – тот, где есть этот пункт; нет – null. */
export async function findSavedPoint(s: SavedPoint): Promise<{ city: CdekCity; points: CdekPoint[]; point: CdekPoint } | null> {
  const cities = await cdekCities(s.city);
  for (const city of cities.slice(0, 5)) {
    const points = await cdekPoints(city.id);
    const point = points.find((p) => p.code.toUpperCase() === s.code);
    if (point) return { city, points, point };
  }
  return null;
}
