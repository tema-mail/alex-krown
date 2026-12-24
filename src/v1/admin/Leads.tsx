import { useState } from 'preact/hooks';
import { crmSave, humanError, type OrderCrm, type ShopOrder } from './save';
import OrderCard from './OrderCard';
import { STAGE_NAME, STAGES, entryOf, goodsLine, isPaid, rub, stageOf, whenShort, type Stage } from './orders-model';

/* Заявки – доска как у EV SIBIR (server/admin.py: board_page + DND_JS): карточку можно перетащить в другой
   этап и открыть. В магазине заявка – заказ без оплаты (сорванная корзина); оплаченный заказ сам лежит
   в «Выполнено» с отметкой «Оплачен» (владелец 11.12.2026). На телефоне перетаскивания нет – этап
   меняется внутри карточки. */
const csv = (rows: ShopOrder[]) => {
  const q = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const head = ['номер', 'дата', 'имя', 'телефон', 'товар', 'сумма', 'скидка за сумму', 'промокод', 'скидка по промокоду', 'оплата', 'этап', 'вход'];
  const body = rows.map((o) => [o.num, whenShort(o.placedAt), o.name, o.phone, goodsLine(o), o.total, o.volumeRub || '', o.promoCode || '', o.promoCode ? (o.promoRub ?? 0) : '', isPaid(o) ? 'оплачен' : 'не оплачен', STAGE_NAME[stageOf(o)], entryOf(o.source)].map(q).join(';'));
  return 'data:text/csv;charset=utf-8,' + encodeURIComponent('﻿' + [head.join(';'), ...body].join('\r\n'));
};

export default function Leads({ orders, onSaved, onReload }: { orders: ShopOrder[]; onSaved: (num: string, crm: OrderCrm) => void; onReload: () => void }) {
  const [q, setQ] = useState('');
  const [src, setSrc] = useState('');
  const [view, setView] = useState<'board' | 'list'>('board');
  const [openNum, setOpenNum] = useState('');
  const [drag, setDrag] = useState('');
  const [over, setOver] = useState<Stage | ''>('');
  const [err, setErr] = useState('');
  const [col, setCol] = useState<Stage>('new'); // на телефоне видна одна колонка доски – этап выбирается кнопкой (мобилка, пункт 9)

  const needle = q.trim().toLowerCase();
  const shown = orders.filter((o) => (!src || entryOf(o.source) === src)
    && (!needle || [o.num, o.name, o.phone, goodsLine(o)].join(' ').toLowerCase().includes(needle)));
  const sources = [...new Set(orders.map((o) => entryOf(o.source)))];
  const open = orders.find((o) => o.num === openNum);

  /* перенос: сразу показываем на новом месте; при отказе сервера – перечитываем заказы с сервера
     (не откатываем к снимку: быстрые переносы подряд могли уже сохраниться) и говорим почему */
  const move = async (num: string, stage: Stage) => {
    const o = orders.find((x) => x.num === num);
    if (!o || stageOf(o) === stage) return;
    const before = o.crm ?? {};
    onSaved(num, { ...before, stage, at: new Date().toISOString() });
    setErr('');
    try {
      onSaved(num, (await crmSave(num, 'stage', stage)).crm);
    } catch (e) {
      onSaved(num, before); // снять оптимистичную запись, иначе перечитывание её сохранит как более новую
      onReload();
      setErr(`Заявка № ${num} не перенесена: ${humanError(e)}`);
    }
  };

  return (
    <>
      <div class="tools">
        <h1>Заявки</h1>
        <span class="seg">
          <button class={view === 'board' ? 'on' : ''} onClick={() => setView('board')}>Доска</button>
          <button class={view === 'list' ? 'on' : ''} onClick={() => setView('list')}>Списком</button>
        </span>
        <input type="search" placeholder="Номер, имя, телефон, товар" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} />
        <select value={src} onChange={(e) => setSrc((e.target as HTMLSelectElement).value)} aria-label="Вход"><option value="">Любой вход</option>{sources.map((s) => <option>{s}</option>)}</select>
        <a class="btn" href={csv(shown)} download="zayavki.csv">⇩ CSV</a>
      </div>
      {err && <p class="gal__err" style="margin:0 0 12px">{err}</p>}
      {view === 'board' ? (
        <>
        <div class="kb-phone" role="group" aria-label="Этап">
          {STAGES.map(([stg, title]) => (
            <button type="button" class={col === stg ? 'on' : ''} aria-pressed={col === stg} onClick={() => setCol(stg)}>{title}<span>{shown.filter((o) => stageOf(o) === stg).length}</span></button>
          ))}
        </div>
        <div class="kb">
          {STAGES.map(([stg, title]) => {
            const items = shown.filter((o) => stageOf(o) === stg);
            return (
              <section
                class={`kb__col${over === stg ? ' is-over' : ''}${col === stg ? ' is-cur' : ''}`}
                onDragOver={(e) => { e.preventDefault(); setOver(stg); }}
                onDragLeave={() => setOver('')}
                onDrop={(e) => { e.preventDefault(); setOver(''); const n = drag || e.dataTransfer?.getData('text/plain') || ''; setDrag(''); if (n) void move(n, stg); }}
              >
                <h2>{title} <span>{items.length}</span></h2>
                {items.map((o) => (
                  <article
                    class={`kb__card${drag === o.num ? ' is-drag' : ''}`}
                    draggable
                    tabIndex={0}
                    role="button"
                    aria-label={`Заявка ${o.num}, ${o.name || 'без имени'}`}
                    onDragStart={(e) => { setDrag(o.num); e.dataTransfer?.setData('text/plain', o.num); }}
                    onDragEnd={() => { setDrag(''); setOver(''); }}
                    onClick={() => setOpenNum(o.num)}
                    onKeyDown={(e) => { if (e.key === 'Enter') setOpenNum(o.num); }}
                  >
                    <p class="kb__who">{o.name || 'Без имени'}</p>
                    <p class="kb__ph">{o.phone || '–'}</p>
                    <p class="kb__goods">{goodsLine(o) || 'Без товаров'}</p>
                    <p class="kb__sum">{rub(o.total)}</p>
                    <p>
                      {isPaid(o) && <span class="tag tag--paid">Оплачен</span>}
                      <span class="tag tag--in">Вход: {entryOf(o.source)}</span>
                      {o.promoCode && <span class="tag">Промокод {o.promoCode}</span>}
                    </p>
                    <p class="kb__meta"><span>№ {o.num}</span><span>{whenShort(o.placedAt)}</span></p>
                  </article>
                ))}
                {!items.length && <p class="muted" style="font-size:12.5px;text-align:center;padding:16px 0;margin:0">Пусто</p>}
              </section>
            );
          })}
        </div>
        </>
      ) : (
        <div class="tw">
          <table class="vt vt--m" style="width:100%;min-width:860px">
            <thead><tr><th>Когда</th><th>Имя</th><th>Телефон</th><th>Товар</th><th>Сумма</th><th>Вход</th><th>Этап</th></tr></thead>
            <tbody>
              {shown.map((o) => (
                <tr style="cursor:pointer" onClick={() => setOpenNum(o.num)}>
                  <td class="c-when">{whenShort(o.placedAt)}</td><td class="c-name">{o.name || 'Без имени'}</td><td class="c-ph">{o.phone || '–'}</td>
                  <td class="c-goods">{goodsLine(o)}</td><td class="c-sum"><b>{rub(o.total)}</b></td><td class="muted c-in">{entryOf(o.source)}</td>
                  <td class="c-st"><span class="tag">{STAGE_NAME[stageOf(o)]}</span>{isPaid(o) && <span class="tag tag--paid">Оплачен</span>}</td>
                </tr>
              ))}
              {!shown.length && <tr><td colSpan={7} class="muted" style="text-align:center;padding:20px">Заявок пока нет</td></tr>}
            </tbody>
          </table>
        </div>
      )}
      {open && <OrderCard order={open} all={orders} mode="lead" onSaved={onSaved} onClose={() => setOpenNum('')} onOpen={(x) => setOpenNum(x.num)} />}
    </>
  );
}
