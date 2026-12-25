import { useState } from 'preact/hooks';
import type { OrderView } from '../../vendor/shop-engine/shop-engine.js';

// Доставка СДЭК в карточке заказа (25.12.2026, владелец: «реальные статусы СДЭК в ЛК»). Данные – из магазина: он сам
// спрашивает СДЭК раз в день, менеджер ничего не вводит. Самовывоз – блока нет.

export interface OrderDelivery {
  track: string | null;
  trackUrl: string | null;
  group: 'before_handover' | 'in_transit' | 'ready_for_pickup' | 'delivered' | 'returned';
  title: string;
  at: string | null;
  checkedAt: string | null;
  history: { title: string; at: string }[];
  pointAddress: string | null;
  days: { min: number; max: number } | null;
}
/** Старый ответ магазина и демо поля не знают – блока нет. */
export const deliveryOf = (o: OrderView): OrderDelivery | null => (o as OrderView & { delivery?: OrderDelivery | null }).delivery ?? null;

const BADGE: Record<OrderDelivery['group'], string> = {
  before_handover: 'Готовим к отправке',
  in_transit: 'В пути',
  ready_for_pickup: 'Можно забирать',
  delivered: 'Получен',
  returned: 'Возвращается',
};
/** Ярлык заказа: посылка СДЭК – по СДЭК, а не по отметке магазина («Доставлен» ставится и по сроку, пока посылка едет).
    До передачи в СДЭК у неоплаченного и оплаченного заказа – статус магазина. */
export function orderBadge(o: OrderView): { title: string; cls: string } {
  const d = deliveryOf(o);
  if (!d || (d.group === 'before_handover' && (o.status === 'awaiting_payment' || o.status === 'paid'))) return { title: o.statusTitle, cls: `lk-st--${o.status}` };
  return { title: BADGE[d.group], cls: `lk-st--${d.group === 'delivered' ? 'delivered' : d.group === 'ready_for_pickup' ? 'ready' : 'way'}` };
}

const when = (iso: string) => new Date(iso).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** Сразу видны последние события; у посылки через полстраны их бывает тридцать – остальные по нажатию. */
const SHOWN = 4;
const Path = ({ rows }: { rows: OrderDelivery['history'] }) => (
  <ol class="lk-dlv__path">
    {rows.map((h, i) => <li key={i}><b>{h.title}</b><span>{when(h.at)}</span></li>)}
  </ol>
);

export function LkDelivery({ d }: { d: OrderDelivery }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(d.track!);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* нет доступа к буферу – номер виден и выделяется пальцем */
    }
  };
  const ready = d.group === 'ready_for_pickup';
  const path = [...d.history].reverse(); // свежее – сверху
  const days = d.days && (d.days.min === d.days.max ? `${d.days.max}` : `${d.days.min}–${d.days.max}`);
  return (
    <section class={`lk-dlv${ready ? ' lk-dlv--ready' : ''}`} aria-label="Доставка СДЭК">
      <p class="lk-dlv__top"><span>Доставка СДЭК</span>{d.checkedAt && <span>Обновлено {when(d.checkedAt)}</span>}</p>
      <h3 class="lk-dlv__now">{d.title}</h3>
      {d.pointAddress && d.group !== 'returned' && <p class="lk-dlv__to">{ready ? '' : 'Пункт выдачи: '}<b>{d.pointAddress}</b></p>}
      {days && (d.group === 'before_handover' || d.group === 'in_transit') && <p class="lk-muted">Срок доставки СДЭК – {days} дн. с приёма посылки.</p>}
      {d.track && (
        <p class="lk-dlv__track">
          <span>Трек <b>{d.track}</b></span>
          <button type="button" onClick={copy} aria-live="polite">{copied ? 'Скопировано' : 'Скопировать'}</button>
        </p>
      )}
      {ready && <p class="lk-muted">Возьмите паспорт или код из СМС от СДЭК.</p>}
      {path.length > 0 && <Path rows={path.slice(0, SHOWN)} />}
      {path.length > SHOWN && (
        <details class="lk-dlv__more">
          <summary>Более ранние события ({path.length - SHOWN})</summary>
          <Path rows={path.slice(SHOWN)} />
        </details>
      )}
      {(d.trackUrl || (ready && d.pointAddress)) && d.group !== 'delivered' && (
        <div class="lk-dlv__btns">
          {ready && d.pointAddress && <a class="btn btn--solid" href={`https://yandex.ru/maps/?text=${encodeURIComponent(`СДЭК, ${d.pointAddress}`)}`} target="_blank" rel="noopener">Маршрут до пункта</a>}
          {d.trackUrl && <a class="btn" href={d.trackUrl} target="_blank" rel="noopener">Отследить на сайте СДЭК</a>}
        </div>
      )}
    </section>
  );
}
