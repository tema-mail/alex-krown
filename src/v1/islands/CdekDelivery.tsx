import { useEffect, useRef, useState } from 'preact/hooks';
import { cdekCities, cdekDays, cdekPoints, cdekQuote, type CdekCity, type CdekPoint, type CdekPrice } from '../cdek';
import { findSavedPoint, type SavedPoint } from '../saved-address';

/* Выбор города и пункта выдачи СДЭК в оформлении заказа (владелец 08.12.2026 дал боевые ключи СДЭК).
   Тариф 136 – склад-склад, то есть только до пункта выдачи: адрес от руки больше не нужен.
   Город СДЭК ищет по полному названию – поэтому спрашиваем его целиком и ищем после паузы в наборе.
   Сбой СДЭК не мешает заказу: показываем ошибку, заказ уходит менеджеру без расчёта доставки. */

export interface CdekChoice {
  city: string;
  cityId: string;
  point: CdekPoint;
  price: CdekPrice | null;
}

const WAIT_MS = 600;

export default function CdekDelivery({ qty, free, invalid, saved, onChange }: { qty: number; free: boolean; invalid: boolean; saved?: SavedPoint | null; onChange: (v: CdekChoice | null) => void }) {
  const [q, setQ] = useState('');
  const [cities, setCities] = useState<CdekCity[] | null>(null);
  const [city, setCity] = useState<CdekCity | null>(null);
  const [points, setPoints] = useState<CdekPoint[] | null>(null);
  const [point, setPoint] = useState<CdekPoint | null>(null);
  const [price, setPrice] = useState<CdekPrice | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const timer = useRef<number | undefined>(undefined);

  /* сохранённый пункт из кабинета – подставляем сами, пока покупатель ничего не набрал (владелец 15.12.2026) */
  const typed = useRef(false);
  useEffect(() => {
    if (!saved || typed.current) return;
    let live = true;
    findSavedPoint(saved)
      .then((r) => {
        if (!live || !r || typed.current) return;
        setCity(r.city);
        setQ(r.city.title);
        setPoint(r.point);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [saved?.code]);

  /* поиск города: после паузы в наборе, от двух букв */
  useEffect(() => {
    clearTimeout(timer.current);
    const name = q.trim();
    if (city && name === city.title) return;
    setCity(null);
    setPoints(null);
    setPoint(null);
    setPrice(null);
    if (name.length < 2) return setCities(null);
    let live = true;
    timer.current = setTimeout(() => {
      setBusy(true);
      setError('');
      cdekCities(name)
        .then((list) => {
          if (!live) return;
          setCities(list);
          if (list.length === 1) setCity(list[0]!);
        })
        .catch((e: unknown) => live && setError(e instanceof Error ? e.message : 'СДЭК не ответил'))
        .finally(() => live && setBusy(false));
    }, WAIT_MS) as unknown as number;
    return () => {
      live = false;
      clearTimeout(timer.current);
    };
  }, [q]);

  /* город выбран – пункты выдачи и цена */
  useEffect(() => {
    if (!city) return;
    let live = true;
    setBusy(true);
    setError('');
    Promise.all([cdekPoints(city.id), cdekQuote(city.id, qty).catch(() => null)])
      .then(([list, p]) => {
        if (!live) return;
        setPoints(list);
        setPrice(p);
        if (list.length === 1) setPoint(list[0]!);
      })
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : 'СДЭК не ответил'))
      .finally(() => live && setBusy(false));
    return () => {
      live = false;
    };
  }, [city?.id, qty]);

  useEffect(() => {
    onChange(city && point ? { city: city.title, cityId: city.id, point, price } : null);
  }, [city?.id, point?.code, price?.priceRub]);

  return (
    <div class="cdek">
      <label class="field">
        Город
        <input value={q} onInput={(e) => ((typed.current = true), setQ((e.target as HTMLInputElement).value))} autocomplete="address-level2" placeholder="Название целиком, например Москва" required />
      </label>
      {!city && cities && cities.length === 0 && !busy && <p class="field__hint">Такого города у СДЭК нет – напишите название целиком, без области.</p>}
      {!city && cities && cities.length > 1 && (
        <label class="field">
          Уточните город
          <select onChange={(e) => setCity(cities.find((c) => c.id === (e.target as HTMLSelectElement).value) ?? null)}>
            <option value="">Выберите из списка</option>
            {cities.map((c) => (
              <option value={c.id}>{c.title}{c.region ? `, ${c.region}` : ''}</option>
            ))}
          </select>
        </label>
      )}
      {city && points && points.length > 0 && (
        <label class="field">
          Пункт выдачи СДЭК
          <select value={point?.code ?? ''} onChange={(e) => (typed.current = true) && setPoint(points.find((p) => p.code === (e.target as HTMLSelectElement).value) ?? null)}>
            <option value="">Выберите пункт</option>
            {points.map((p) => (
              <option value={p.code}>{p.address}{p.work ? ` (${p.work})` : ''}</option>
            ))}
          </select>
          {invalid && !point && <span class="field__err">Выберите пункт выдачи</span>}
        </label>
      )}
      {city && points && points.length === 0 && !busy && <p class="field__hint">В этом городе у СДЭК нет пунктов выдачи – напишите менеджеру, предложим вариант.</p>}
      {busy && <p class="field__hint">Спрашиваем СДЭК…</p>}
      {error && <p class="field__err">{error}</p>}
      {point && (
        <p class="cdek__sum">
          {free
            ? `Доставка бесплатно${price ? `, ${cdekDays(price)} дн. после отправки` : ''}`
            : price
              ? `Доставка ${price.priceRub.toLocaleString('ru-RU')} ₽, ${cdekDays(price)} дн. после отправки`
              : 'Стоимость доставки посчитает менеджер'}
        </p>
      )}
    </div>
  );
}
