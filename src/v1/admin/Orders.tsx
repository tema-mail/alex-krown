import { useEffect, useMemo, useState } from 'preact/hooks';
import { humanError, zayavki, type ShopOrder } from './save';

/* «Продажи» и «Заявки» админки магазина «Вариант 1» – по модели заказов Тильды: номер, дата, покупатель,
   состав с размерами, сумма, доставка, способ и статус оплаты, статус заказа, источник (UTM), история.
   Заявки – обращения без оплаты (формы, «перезвоните»), этапы как на доске.
   С 08.12.2026 здесь настоящие заказы боевого сайта (владелец: «делай, чтобы заявки туда и шли»): сервер
   отдаёт их по адресу /ak-save/zayavki – то, что покупатель оставил в форме (имя, телефон, город, состав,
   комментарий, источник) и статус заказа. Данные обновляются раз в минуту, список – каждую минуту сам.
   Этап заявки берётся из статуса заказа, менять его и работать с оплатами – в админке магазина (ADMIN_URL). */
const ADMIN_URL = 'https://admin.alex-krown.com/orders/';

export type PayStatus = 'не оплачен' | 'оплачен' | 'частично' | 'возврат';
export type OrderStatus = 'новый' | 'подтверждён' | 'собран' | 'отправлен' | 'получен' | 'отменён';
export interface OrderItem { uid: string; title: string; size: string; qty: number; price: number }
export interface Order {
  id: string; createdAt: string; customer: { name: string; phone: string; email?: string; city: string; address?: string };
  items: OrderItem[]; delivery: { method: string; cost: number | null }; promo?: string; discount?: number;
  payment: { method: string; status: PayStatus }; status: OrderStatus;
  source: { channel: string; utm_source?: string; utm_medium?: string; utm_campaign?: string; referrer?: string };
  comment?: string; history: { at: string; text: string }[];
}
export interface Lead { id: string; createdAt: string; name: string; phone: string; form: string; page: string; message?: string; stage: 'новая' | 'в работе' | 'выполнена' | 'отказ'; source: string }

const PAY: PayStatus[] = ['не оплачен', 'оплачен', 'частично', 'возврат'];
const FLOW: OrderStatus[] = ['новый', 'подтверждён', 'собран', 'отправлен', 'получен', 'отменён'];
/* этапы – как на доске EV SIBIR (Новые, В работе, Выполнена, Отказ); «Записан» у EV – запись на услугу, здесь не нужен */
const STAGES: Lead['stage'][] = ['новая', 'в работе', 'выполнена', 'отказ'];
const rub = (n: number) => n.toLocaleString('ru-RU').replace(/ /g, ' ') + ' ₽';
const dt = (s: string) => new Date(s).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const sum = (o: Order) => o.items.reduce((s, i) => s + i.price * i.qty, 0) - (o.discount ?? 0) + (o.delivery.cost ?? 0);
const payColor: Record<PayStatus, string> = { 'не оплачен': '#b0333f', оплачен: '#1f7a4d', частично: '#a86b00', возврат: '#55605d' };

const ORDER_STATUS: Record<string, OrderStatus> = {
  awaiting_payment: 'новый', paid: 'подтверждён', shipped: 'отправлен', delivered: 'получен', settled: 'получен', cancelled: 'отменён',
};
const PAY_STATUS: Record<string, PayStatus> = {
  awaiting_payment: 'не оплачен', paid: 'оплачен', shipped: 'оплачен', delivered: 'оплачен', settled: 'оплачен', cancelled: 'не оплачен',
};
const STAGE_BY_STATUS: Record<string, Lead['stage']> = {
  awaiting_payment: 'новая', paid: 'в работе', shipped: 'в работе', delivered: 'выполнена', settled: 'выполнена', cancelled: 'отказ',
};
/** «Платье B & W, размер L» → название и размер отдельно (на сайте размер входит в позицию заказа) */
const splitSize = (title: string) => {
  const m = /^(.*),\s*размер\s+(.+)$/i.exec(title);
  return m ? { title: m[1], size: m[2] } : { title, size: '–' };
};

function toOrder(o: ShopOrder): Order {
  const items: OrderItem[] = o.items.map((i, n) => ({ uid: `${o.id}-${n}`, ...splitSize(i.title), qty: i.qty, price: i.price }));
  const goods = items.reduce((s, i) => s + i.price * i.qty, 0);
  /* в сумме заказа уже есть доставка и списанные баллы – раскладываем разницу, чтобы итог совпал с сервером */
  const diff = Math.round((o.total - goods) * 100) / 100;
  const history = [{ at: o.placedAt, text: 'Заказ оформлен на сайте' }];
  if (o.paidAt) history.push({ at: o.paidAt, text: 'Оплата получена' });
  return {
    id: o.num, createdAt: o.placedAt,
    customer: { name: o.name || 'Без имени', phone: o.phone || '–', email: o.email || undefined, city: o.city || '–', address: o.address || undefined },
    items,
    delivery: { method: o.delivery || '–', cost: diff > 0 ? diff : 0 },
    discount: diff < 0 ? -diff : 0,
    payment: { method: o.payment || '–', status: PAY_STATUS[o.status] ?? 'не оплачен' },
    status: ORDER_STATUS[o.status] ?? 'новый',
    source: { channel: o.source || 'Прямой заход' },
    comment: o.comment || undefined,
    history,
  };
}

function toLead(o: ShopOrder): Lead {
  const parts = [o.items.map((i) => `${i.title}${i.qty > 1 ? ` × ${i.qty}` : ''}`).join('; '), rub(o.total), o.delivery, o.city, o.comment];
  return {
    id: o.num, createdAt: o.placedAt, name: o.name || 'Без имени', phone: o.phone || '–',
    form: 'Оформление заказа', page: o.page || '/checkout/',
    message: parts.filter(Boolean).join(' · '),
    stage: STAGE_BY_STATUS[o.status] ?? 'новая',
    source: o.source || 'Прямой заход',
  };
}

function SalesView({ orders }: { orders: Order[] }) {
  const [st, setSt] = useState('');
  const [pay, setPay] = useState('');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<Order | null>(null);
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return orders.filter((o) => (!st || o.status === st) && (!pay || o.payment.status === pay) && (!s || [o.id, o.customer.name, o.customer.phone, ...o.items.map((i) => i.title)].join(' ').toLowerCase().includes(s)));
  }, [orders, st, pay, q]);
  const paid = orders.filter((o) => o.payment.status === 'оплачен' && o.status !== 'отменён');
  const revenue = paid.reduce((s, o) => s + sum(o), 0);

  return (
    <>
      <div class="kpi" style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin-bottom:14px">
        {[['Заказов', String(orders.length)], ['Оплачено', String(paid.length)], ['Выручка (оплаченные)', rub(revenue)], ['Средний чек', paid.length ? rub(Math.round(revenue / paid.length)) : '–']].map(([t, v]) => (
          <div class="panel" style="margin:0"><p class="muted" style="margin:0 0 6px;font-size:12px">{t}</p><b style="font-size:22px">{v}</b></div>
        ))}
      </div>
      <div class="tools">
        <h1>Продажи</h1>
        <input type="search" placeholder="Номер, имя, телефон, товар" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} />
        <select value={st} onChange={(e) => setSt((e.target as HTMLSelectElement).value)} aria-label="Статус заказа"><option value="">Все статусы</option>{FLOW.map((s) => <option>{s}</option>)}</select>
        <select value={pay} onChange={(e) => setPay((e.target as HTMLSelectElement).value)} aria-label="Оплата"><option value="">Любая оплата</option>{PAY.map((s) => <option>{s}</option>)}</select>
      </div>
      <div class="panel" style="padding:0;overflow:auto">
        <table class="vt" style="width:100%;min-width:900px">
          <thead><tr><th>№</th><th>Дата</th><th>Покупатель</th><th>Состав</th><th>Сумма</th><th>Оплата</th><th>Статус</th><th>Источник</th></tr></thead>
          <tbody>
            {shown.map((o) => (
              <tr style="cursor:pointer" onClick={() => setOpen(o)}>
                <td><b>{o.id}</b></td><td>{dt(o.createdAt)}</td>
                <td>{o.customer.name}<br /><span class="muted">{o.customer.city}</span></td>
                <td>{o.items.map((i) => <div>{i.title}{i.size && `, ${i.size}`} × {i.qty}</div>)}</td>
                <td><b>{rub(sum(o))}</b></td>
                <td><span style={`color:${payColor[o.payment.status]};font-weight:600`}>{o.payment.status}</span><br /><span class="muted">{o.payment.method}</span></td>
                <td><span class="chip">{o.status}</span></td>
                <td class="muted">{o.source.utm_source || o.source.channel}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {shown.length === 0 && <p class="muted" style="padding:28px;text-align:center">{orders.length ? 'Ничего не найдено' : 'Здесь заказов пока нет – настоящие лежат в админке магазина'}</p>}
      </div>

      {open && (
        <div class="ed" role="dialog" aria-modal="true" aria-label={`Заказ ${open.id}`}>
          <div class="ed__bg" onClick={() => setOpen(null)} />
          <div class="ed__panel">
            <header class="ed__head">
              <div><p class="muted" style="margin:0;font-size:12px">Продажи → заказ</p><h2>Заказ № {open.id}</h2></div>
              <button class="btn" onClick={() => setOpen(null)}>Закрыть</button>
            </header>
            <div class="ed__body">
              <div class="fgrid">
                <label class="f"><span>Статус заказа</span><b>{open.status}</b></label>
                <label class="f"><span>Оплата</span><b>{open.payment.status} · {open.payment.method}</b></label>
              </div>
              <p class="muted" style="margin:0 0 10px">Статус и оплату меняет админка магазина – <a href={ADMIN_URL} target="_blank" rel="noopener">открыть заказ там</a>.</p>
              <h3 class="ed__h3">Покупатель</h3>
              <p>{open.customer.name} · <a href={`tel:${open.customer.phone}`}>{open.customer.phone}</a>{open.customer.email && <> · {open.customer.email}</>}<br />{open.customer.city}{open.customer.address && `, ${open.customer.address}`}</p>
              <h3 class="ed__h3">Состав</h3>
              <table class="vt" style="width:100%"><tbody>
                {open.items.map((i) => <tr><td>{i.title}</td><td>{i.size}</td><td>{i.qty} шт.</td><td style="text-align:right">{rub(i.price * i.qty)}</td></tr>)}
                {open.discount ? <tr><td colSpan={3}>Скидка{open.promo && ` (промокод ${open.promo})`}</td><td style="text-align:right">−{rub(open.discount)}</td></tr> : null}
                <tr><td colSpan={3}>Доставка: {open.delivery.method}</td><td style="text-align:right">{open.delivery.cost == null ? 'по тарифу' : rub(open.delivery.cost)}</td></tr>
                <tr><td colSpan={3}><b>Итого</b></td><td style="text-align:right"><b>{rub(sum(open))}</b></td></tr>
              </tbody></table>
              <h3 class="ed__h3">Источник</h3>
              <p class="muted">Канал: {open.source.channel}{open.source.utm_source && ` · utm_source=${open.source.utm_source}`}{open.source.utm_medium && ` · utm_medium=${open.source.utm_medium}`}{open.source.utm_campaign && ` · utm_campaign=${open.source.utm_campaign}`}</p>
              {open.comment && <><h3 class="ed__h3">Комментарий</h3><p>{open.comment}</p></>}
              <h3 class="ed__h3">История</h3>
              {open.history.map((h) => <p class="muted" style="margin:2px 0">{dt(h.at)} – {h.text}</p>)}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

/* Заявки – как доска EV SIBIR (server/admin.py: board_page, list_page, export_csv): вид «Доска / Списком»,
   выгрузка CSV (UTF-8 с BOM, «;»). Перетаскивания нет: этап берётся из статуса заказа на сервере. */
const STAGE_TITLE: Record<Lead['stage'], string> = { 'новая': 'Новые', 'в работе': 'В работе', 'выполнена': 'Выполнена', 'отказ': 'Отказ' };
const leadsCsv = (rows: Lead[]) => {
  const q = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const head = ['номер', 'дата', 'имя', 'телефон', 'форма', 'страница', 'этап', 'источник', 'сообщение'];
  const body = rows.map((l) => [l.id, dt(l.createdAt), l.name, l.phone, l.form, l.page, STAGE_TITLE[l.stage], l.source, l.message ?? ''].map(q).join(';'));
  return 'data:text/csv;charset=utf-8,' + encodeURIComponent('\ufeff' + [head.join(';'), ...body].join('\r\n'));
};

function LeadsView({ leads: list }: { leads: Lead[] }) {
  const [q, setQ] = useState('');
  const [src, setSrc] = useState('');
  const [view, setView] = useState<'board' | 'list'>('board');
  const needle = q.trim().toLowerCase();
  const shown = list.filter((l) => (!src || l.source === src) && (!needle || [l.id, l.name, l.phone].join(' ').toLowerCase().includes(needle)));
  const sources = [...new Set(list.map((l) => l.source))];
  return (
    <>
      <div class="tools">
        <h1>Заявки</h1>
        <span class="seg">
          <button class={view === 'board' ? 'on' : ''} onClick={() => setView('board')}>Доска</button>
          <button class={view === 'list' ? 'on' : ''} onClick={() => setView('list')}>Списком</button>
        </span>
        <input type="search" placeholder="Номер, имя, телефон" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} />
        <select value={src} onChange={(e) => setSrc((e.target as HTMLSelectElement).value)}><option value="">Все источники</option>{sources.map((s) => <option>{s}</option>)}</select>
        <a class="btn" href={leadsCsv(shown)} download="leads.csv">⇩ CSV</a>
      </div>
      {view === 'board' ? (
        <div class="kb">
          {STAGES.map((stg) => (
            <section class="kb__col">
              <h2>{STAGE_TITLE[stg]} <span>{shown.filter((l) => l.stage === stg).length}</span></h2>
              {shown.filter((l) => l.stage === stg).map((l) => (
                <article class="kb__card">
                  <p class="kb__top"><b>№ {l.id}</b><span class="chip">{l.form}</span></p>
                  <p class="kb__who">{l.name} · {l.phone}</p>
                  {l.message && <p>{l.message}</p>}
                  <p class="kb__meta"><span>{dt(l.createdAt)}</span><span class="muted">{l.source}</span></p>
                </article>
              ))}
              {shown.filter((l) => l.stage === stg).length === 0 && <p class="muted" style="font-size:12.5px;text-align:center;padding:16px 0">Пусто</p>}
            </section>
          ))}
        </div>
      ) : (
        <div class="tw">
          <table class="vt" style="width:100%">
            <thead><tr><th>Когда</th><th>Имя</th><th>Телефон</th><th>Источник</th><th>Этап</th></tr></thead>
            <tbody>
              {shown.map((l) => <tr><td>{dt(l.createdAt)}</td><td>{l.name}</td><td>{l.phone}</td><td class="muted">{l.source}</td><td><span class="chip">{STAGE_TITLE[l.stage]}</span></td></tr>)}
              {!shown.length && <tr><td colSpan={5} class="muted" style="text-align:center;padding:20px">Заявок пока нет</td></tr>}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

export default function Orders({ mode }: { mode: 'sales' | 'leads' }) {
  const [list, setList] = useState<ShopOrder[] | null>(null);
  const [at, setAt] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(true);

  /* заявки и заказы приходят с сервера сами: сервер пересобирает их раз в минуту, страница – тоже */
  const load = async () => {
    setBusy(true);
    try {
      const r = await zayavki();
      setList(r.orders);
      setAt(r.at);
      setErr('');
    } catch (e: any) {
      setErr(humanError(e));
    }
    setBusy(false);
  };
  useEffect(() => {
    load();
    const t = setInterval(load, 60000);
    return () => clearInterval(t);
  }, []);

  const orders = useMemo(() => (list ?? []).map(toOrder), [list]);
  const leads = useMemo(() => (list ?? []).map(toLead), [list]);
  const when = at ? new Date(at).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';

  return (
    <div>
      <p class={`sync sync--${err ? 'off' : 'on'}`}>
        <span class="sync__dot" />
        {err
          ? `Не удалось получить заявки: ${err}`
          : list === null
            ? 'Получаем заявки с сервера…'
            : mode === 'sales'
              ? `Заказы с сайта: ${list.length}. Данные с сервера магазина, обновлены ${when}.`
              : `Заявки с сайта: ${list.length}. Заявка и заказ здесь – одно и то же: на сайте одна форма, оформление заказа. Этап берётся из статуса заказа, обновлено ${when}.`}
        <span style="margin-left:auto;display:flex;gap:8px">
          <button class="btn" disabled={busy} onClick={() => void load()}>{busy ? 'Обновляем…' : 'Обновить'}</button>
          <a class="btn" href={ADMIN_URL} target="_blank" rel="noopener">Статусы и оплаты</a>
        </span>
      </p>
      {mode === 'sales' ? <SalesView orders={orders} /> : <LeadsView leads={leads} />}
    </div>
  );
}
