import { useState } from 'preact/hooks';
import { crmSave, humanError, type OrderCrm, type ShopOrder } from './save';
import {
  SALE_NAME, SALE_STATUSES, STAGE_NAME, STAGES, entryOf, isPaid, rub, saleStatusOf, samePhone, splitSize, stageOf, when,
  type SaleStatus, type Stage,
} from './orders-model';

/* Карточка заявки и заказа (11.12.2026) – как карточка заявки EV SIBIR (server/admin_lead.py), лаконично:
   кто, что купил и на какую сумму, откуда пришёл («Вход»), статус, комментарии, история.
   Владелец: «мне точно нужен вход… товар поставить, какой купил, и сумму». Правило для всех ЛК магазинов. */
const ADMIN_URL = 'https://admin.alex-krown.com/orders/';
const CUSTOMER_URL = 'https://admin.alex-krown.com/customers/card/?id=';

const Row = ({ k, children }: { k: string; children: any }) => (
  <div class="row"><span>{k}</span><span>{children}</span></div>
);

export default function OrderCard({ order: o, all, mode, onSaved, onClose, onOpen }: {
  order: ShopOrder; all: ShopOrder[]; mode: 'lead' | 'sale';
  onSaved: (num: string, crm: OrderCrm) => void; onClose: () => void; onOpen: (o: ShopOrder) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [text, setText] = useState('');
  const [shop, setShop] = useState<{ ok: boolean; message: string } | null>(null);
  const paid = isPaid(o);
  const goods = o.items.reduce((s, i) => s + i.price * i.qty, 0);
  const promoRub = o.promoRub ?? 0;
  const volumeRub = o.volumeRub ?? 0;
  /* доставка (+) или списанные баллы (−) – итог как на сервере; скидка по промокоду – своей строкой */
  const extra = Math.round((o.total - goods + volumeRub + promoRub) * 100) / 100;
  const others = samePhone(o, all);
  const phone = (o.phone || '').replace(/[^\d+]/g, '');
  const stage = stageOf(o);
  const status = saleStatusOf(o);

  const send = async (kind: 'stage' | 'status' | 'comment' | 'test', value: string | boolean) => {
    setBusy(true);
    setErr('');
    try {
      const r = await crmSave(o.num, kind, value);
      onSaved(o.num, r.crm);
      setShop(r.shop ?? null);
      if (kind === 'test' && value === true) onClose(); // заказ уходит из списков – карточку закрываем сами
      if (kind === 'comment') setText('');
    } catch (e) {
      setErr(humanError(e));
    }
    setBusy(false);
  };

  const history = [
    { at: o.placedAt, text: 'Заказ оформлен на сайте' },
    ...(o.paidAt ? [{ at: o.paidAt, text: 'Оплата получена' }] : []),
    ...(o.crm?.log ?? []).map((l) => ({ at: l.at, text: `${l.text} – ${l.who}` })),
  ].sort((a, b) => a.at.localeCompare(b.at));

  return (
    <div class="ed" role="dialog" aria-modal="true" aria-label={`Заказ ${o.num}`}>
      <div class="ed__bg" onClick={onClose} />
      <div class="ed__panel ed__panel--narrow oc">
        <header class="ed__head">
          <div>
            <p class="muted" style="margin:0;font-size:12px">{mode === 'lead' ? 'Заявки' : 'Продажи'} → {when(o.placedAt)}</p>
            <h2>
              {mode === 'lead' ? 'Заявка' : 'Заказ'} № {o.num}{' '}
              <span class="tag">{mode === 'lead' ? STAGE_NAME[stage] : SALE_NAME[status]}</span>
              {paid ? <span class="tag tag--paid">Оплачен</span> : <span class="tag">Не оплачен</span>}
            </h2>
          </div>
          <button class="btn" onClick={onClose}>Закрыть</button>
        </header>
        <div class="ed__body">
          <section class="oc__sec">
            <h3>Покупатель</h3>
            <Row k="Имя">{o.name || 'Без имени'}</Row>
            <Row k="Аккаунт">
              {o.customerId && /^[1-9]\d{0,17}$/.test(o.customerId)
                ? <a class="btn" href={CUSTOMER_URL + o.customerId} target="_blank" rel="noopener">Карточка клиента →</a>
                : 'нет аккаунта – гость или данные удалены'}
            </Row>
            <Row k="Телефон">{o.phone ? <a href={`tel:${phone}`} style="font-weight:600">{o.phone}</a> : '–'}</Row>
            {o.email && <Row k="Почта"><a href={`mailto:${o.email}`}>{o.email}</a></Row>}
            <Row k="Город и адрес">{[o.city, o.address].filter(Boolean).join(', ') || '–'}</Row>
            <Row k="Уже обращался">
              {others.length
                ? others.slice(0, 10).map((x, n) => (
                    <>{n ? ', ' : ''}<a href="#" onClick={(e) => { e.preventDefault(); onOpen(x); }}>№ {x.num}</a> от {when(x.placedAt)}{isPaid(x) ? ' (оплачен)' : ''}</>
                  ))
                : 'нет, первый заказ с этого номера'}
            </Row>
          </section>

          <section class="oc__sec">
            <h3>Что купил</h3>
            <table class="vt" style="width:100%"><tbody>
              {o.items.map((i) => {
                const s = splitSize(i.title);
                return <tr><td>{s.title}</td><td class="muted">{s.size || ''}</td><td>{i.qty} шт.</td><td style="text-align:right">{rub(i.price * i.qty)}</td></tr>;
              })}
              {volumeRub > 0 && <tr><td colSpan={3}>Скидка за сумму заказа{o.volumePercent ? ` ${o.volumePercent}%` : ''}</td><td style="text-align:right">−{rub(volumeRub)}</td></tr>}
              {o.promoCode && <tr><td colSpan={3}>Промокод <b>{o.promoCode}</b>{promoRub > 0 ? '' : ' (на доставку)'}</td><td style="text-align:right">{promoRub > 0 ? `−${rub(promoRub)}` : ''}</td></tr>}
              {extra > 0 && <tr><td colSpan={3}>Доставка</td><td style="text-align:right">{rub(extra)}</td></tr>}
              {extra < 0 && <tr><td colSpan={3}>Списано баллами</td><td style="text-align:right">−{rub(-extra)}</td></tr>}
              <tr><td colSpan={3}><b>Сумма заказа</b></td><td style="text-align:right"><b>{rub(o.total)}</b></td></tr>
            </tbody></table>
            <Row k="Доставка">{o.delivery || '–'}</Row>
            <Row k="Оплата">{o.payment || '–'} · {paid ? <b style="color:#1f6a3e">оплачен{o.paidAt ? ` ${when(o.paidAt)}` : ''}</b> : <b style="color:#9b2533">не оплачен</b>}</Row>
            {o.comment && <Row k="Комментарий покупателя">{o.comment}</Row>}
          </section>

          <section class="oc__sec">
            <h3>Вход</h3>
            <Row k="Откуда пришёл"><b>{entryOf(o.source)}</b></Row>
            <Row k="Где оформил">{o.page || '/checkout/'}</Row>
          </section>

          <section class="oc__sec">
            <h3>{mode === 'lead' ? 'Этап' : 'Статус заказа'}</h3>
            <div class="pick">
              {mode === 'lead'
                ? STAGES.map(([k, t]) => <button class={stage === k ? 'on' : ''} disabled={busy} onClick={() => stage !== k && send('stage', k as Stage)}>{t}</button>)
                : SALE_STATUSES.map(([k, t]) => <button class={status === k ? 'on' : ''} disabled={busy} onClick={() => status !== k && send('status', k as SaleStatus)}>{t}</button>)}
            </div>
            {shop && <p class={shop.ok ? 'muted' : 'gal__err'} style="margin:10px 0 0">{shop.message}</p>}
            {shop && !shop.ok && (status === 'sent' || status === 'delivered') && <button class="btn" style="margin-top:8px" disabled={busy} onClick={() => send('status', status)}>Повторить отметку в магазине</button>}
            {mode === 'sale' && o.crm?.deliveredAt && <p class="muted" style="margin:10px 0 0">Доставлен – отмечено {when(o.crm.deliveredAt)}</p>}
            {mode === 'sale' && <p class="muted" style="margin:10px 0 0;font-size:12.5px">«Отправлен» и «Доставлен» ставятся руками – для СДЭК, своей доставки и самовывоза; магазин отмечает заказ тем же нажатием, по «Доставлен» начисляются баллы. Деньги и возвраты – в <a href={ADMIN_URL} target="_blank" rel="noopener">админке магазина</a>.</p>}
          </section>

          <section class="oc__sec">
            <h3>Комментарии</h3>
            {(o.crm?.comments ?? []).map((c) => <div class="cmt"><i>{when(c.at)} · {c.who}</i>{c.text}</div>)}
            {!(o.crm?.comments ?? []).length && <p class="muted" style="margin:0 0 10px">Комментариев нет</p>}
            <textarea placeholder="Что обсудили, о чём договорились" value={text} onInput={(e) => setText((e.target as HTMLTextAreaElement).value)} />
            <button class="btn primary" style="margin-top:8px" disabled={busy || !text.trim()} onClick={() => send('comment', text)}>Добавить</button>
          </section>

          {err && <p class="gal__err">{err}</p>}

          <section class="oc__sec">
            <h3>Тестовый заказ</h3>
            <p class="muted" style="margin:0 0 10px;font-size:12.5px">{o.crm?.test ? 'Заказ отмечен как тестовый: в «Заявках», «Продажах» и выручке его нет.' : 'Свой проверочный заказ можно убрать из «Заявок», «Продаж» и выручки. В магазине он останется, отметку можно снять.'}</p>
            <button class="btn" disabled={busy} onClick={() => send('test', !o.crm?.test)}>{o.crm?.test ? 'Вернуть в списки' : 'Это тестовый заказ – убрать'}</button>
          </section>

          <section class="oc__sec">
            <h3>История</h3>
            {history.map((h) => <p class="muted" style="margin:2px 0">{when(h.at)} – {h.text}</p>)}
          </section>
        </div>
      </div>
    </div>
  );
}
