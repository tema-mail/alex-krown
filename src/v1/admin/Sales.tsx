import { useMemo, useState } from 'preact/hooks';
import type { OrderCrm, ShopOrder } from './save';
import OrderCard from './OrderCard';
import { SALE_NAME, SALE_STATUSES, entryOf, goodsLine, isPaid, rub, saleStatusOf, whenShort } from './orders-model';

/* Продажи – оплаченные заказы (прошли эквайринг). Статус по умолчанию «Оплачен» – это «выигран»;
   «Отправлен», «Доставлен», «Возврат», «Отменён» ставятся руками в карточке (владелец 11.12.2026:
   «всегда иметь возможность просто в карточке статус поставить на доставлен»). Заказы без оплаты – в «Заявках». */
const short = (s: string | null) => (s || '–').split(/[,–]/)[0].trim();

export default function Sales({ orders, onSaved }: { orders: ShopOrder[]; onSaved: (num: string, crm: OrderCrm) => void }) {
  const [st, setSt] = useState('');
  const [q, setQ] = useState('');
  const [openNum, setOpenNum] = useState('');
  const sales = useMemo(() => orders.filter(isPaid), [orders]);
  const needle = q.trim().toLowerCase();
  const shown = sales.filter((o) => (!st || saleStatusOf(o) === st)
    && (!needle || [o.num, o.name, o.phone, goodsLine(o)].join(' ').toLowerCase().includes(needle)));
  /* в выручку не идут возвраты и отменённые */
  const won = sales.filter((o) => !['return', 'cancelled'].includes(saleStatusOf(o)));
  const revenue = won.reduce((s, o) => s + o.total, 0);
  /* выручка за месяц – здесь же и по тому же правилу (без тестовых, возвратов и отмен); в «Заказах» магазина плитка выручки
     скрыта, чтобы не было двух разных чисел (Артём 24.12.2026, мобилка, пункт 11) */
  const m0 = new Date(); m0.setDate(1); m0.setHours(0, 0, 0, 0);
  const month = won.filter((o) => new Date(o.paidAt || o.placedAt) >= m0).reduce((s, o) => s + o.total, 0);
  const delivered = sales.filter((o) => saleStatusOf(o) === 'delivered').length;
  const open = sales.find((o) => o.num === openNum) ?? orders.find((o) => o.num === openNum);

  return (
    <>
      <div class="kpi4">
        {[['Продаж', String(won.length)], ['Выручка', rub(revenue), `за месяц ${rub(month)}`], ['Средний чек', won.length ? rub(revenue / won.length) : '–'], ['Доставлено', `${delivered} из ${won.length}`]].map(([t, v, sub]) => (
          <div class="panel" style="margin:0"><p class="muted" style="margin:0 0 6px;font-size:12px">{t}</p><b style="font-size:22px">{v}</b>{sub && <p class="muted" style="margin:4px 0 0;font-size:12px">{sub}</p>}</div>
        ))}
      </div>
      <div class="tools">
        <h1>Продажи</h1>
        <input type="search" placeholder="Номер, имя, телефон, товар" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} />
        <select value={st} onChange={(e) => setSt((e.target as HTMLSelectElement).value)} aria-label="Статус заказа"><option value="">Все статусы</option>{SALE_STATUSES.map(([k, t]) => <option value={k}>{t}</option>)}</select>
      </div>
      <div class="tw">
        <table class="vt vt--m vt--sales" style="width:100%;min-width:900px">
          <thead><tr><th>№</th><th>Оплачен</th><th>Покупатель</th><th>Товар</th><th>Сумма</th><th>Доставка</th><th>Статус</th><th>Вход</th></tr></thead>
          <tbody>
            {shown.map((o) => {
              const s = saleStatusOf(o);
              return (
                <tr style="cursor:pointer" onClick={() => setOpenNum(o.num)}>
                  <td class="c-num"><b>{o.num}</b></td><td class="c-when">{whenShort(o.paidAt || o.placedAt)}</td>
                  <td class="c-name">{o.name || 'Без имени'}<br /><span class="muted">{o.city || ''}</span></td>
                  <td class="c-goods">{goodsLine(o)}</td>
                  <td class="c-sum"><b>{rub(o.total)}</b></td>
                  <td class="muted c-del">{short(o.delivery)}</td>
                  <td class="c-st"><span class={`tag${s === 'paid' || s === 'delivered' ? ' tag--paid' : s === 'return' || s === 'cancelled' ? ' tag--bad' : ''}`}>{SALE_NAME[s]}</span></td>
                  <td class="muted c-in">{entryOf(o.source)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!shown.length && <p class="muted" style="padding:28px;text-align:center;margin:0">{sales.length ? 'Ничего не найдено' : 'Оплаченных заказов пока нет – заказы без оплаты лежат в «Заявках»'}</p>}
      </div>
      {open && <OrderCard order={open} all={orders} mode="sale" onSaved={onSaved} onClose={() => setOpenNum('')} onOpen={(x) => setOpenNum(x.num)} />}
    </>
  );
}
