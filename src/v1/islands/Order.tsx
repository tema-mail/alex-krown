import { useEffect, useState } from 'preact/hooks';
import { cart, cartTotal, clearCart, fmt, MAX_QTY, removeFromCart, setQty } from '../store';
import { ecPurchase } from '../ecommerce';
import { leadFields } from '../attribution';
import { FREE_DELIVERY_FROM, FREE_DELIVERY_SHORT, isFreeDelivery, toFreeDelivery } from '../delivery';

/** Источник заказа для сервера магазина: кроме источника – страница заказа, страница входа и метки. */
function orderAttribution() {
  const { 'Источник': source, 'Страница заявки': page, 'Страница входа': landing, ...marks } = leadFields();
  return { source, page, landing, marks };
}
import { API_MODE, HIDE_LK, STAND, earnFor, getShop, lineId, pointsWord, PROGRAM, snap, v1url } from '../loyalty';
import { cardAvailable, startPayment } from '../pay';
import CdekDelivery, { type CdekChoice } from './CdekDelivery';
import { saveCdekPoint, savedCdekPoint, type SavedPoint } from '../saved-address';
import PromoField from './PromoField';
import { dropPromo, promoCode, promoExtra, promoItemsDiscount, promoResult, recheckPromo } from '../promo';
import { pct, stepsOf, volumeOf } from '../volume';

const VOLUME_STEPS = stepsOf(PROGRAM);
import { cdekDays } from '../cdek';
import { PICKUP, PICKUP_LINE, PICKUP_MAP } from '../pickup';
import type { QuoteView, ShopApi } from '../../vendor/shop-engine/shop-engine.js';
import { setUsePointsChoice, usePointsChoice } from '../cartPoints';

/* Оформление заказа магазина «Вариант 1». Своего сервера у сайта нет, поэтому заказ собирается
   в заявку и уходит на сервер магазина: админка и уведомление в Telegram бренда. Вручную покупатель
   ничего не пересылает (владелец 07.12.2026). Оплата онлайн без сервера невозможна –
   покупатель выбирает удобный способ, менеджер присылает ссылку на оплату.
   Баллы (docs/ПЛАН-ЛК.md, решение 4; как Order.tsx Milovini): в демо-кабинете менеджеру «Итого» уходит без вычета
   баллов, а демо-баллы – отдельной строкой «не применять». Кабинет на сервере (API_MODE, docs/ПЛАН-ЛК-СЕРВЕР.md,
   решение 6): заказ записывается в базу магазина, баллы удерживаются до оплаты (отмечает магазин в админке),
   менеджеру – «Баллами» и «К оплате» с вычетом. Сбой кабинета не мешает настоящему заказу – он уходит без баллов.
   Оплата картой онлайн (план shop-modules ПЛАН-ОПЛАТА-ЮKASSA, P9): вошедший покупатель в режиме API, если у магазина
   подключена ЮKassa, – заказ на сервере → payments.start → страница ЮKassa → /v1/checkout-paid/. Доставка в платёж не
   входит (решение по умолчанию, владелец ещё не выбрал): товары картой, доставку менеджер считает отдельно – текст
   заказа сохраняется в этой вкладке, после оплаты покупатель отправляет его менеджеру. Гость, «Долями», «Рассрочка»
   и демо-сборка – как раньше, текстом менеджеру. */
/* Ручной отправки заказа нет (владелец 07.12.2026: «никакого ручного отсылания заказа покупателем!»):
   заявка уходит сама – в админку магазина и в Telegram бренда уведомлением магазина. Телефон ниже –
   только чтобы покупатель мог позвонить с вопросом. */
const ORDER_PHONE = { href: 'tel:+79830055859', text: '+7 983-005-58-59' };

/* условия – со страницы «Доставка и оплата» бренда */
const DELIVERY = [
  ['cdek', 'СДЭК – пункт выдачи', `Сборка заказа 2–3 рабочих дня, отправка из Новосибирска. ${FREE_DELIVERY_SHORT} к оплате (после баллов), ниже – по тарифам СДЭК`],
  ['pickup', 'Самовывоз – Новосибирск', `Бесплатно. ${PICKUP.address}. ${PICKUP.hours}`],
] as const;
const LAST = 'ak_v1_last_order';
/* Оплата на сайте (владелец 08.12.2026: три способа, отдельной строки «Картой онлайн» нет): первый способ –
   ЮKassa. Магазин отдаёт оплату картой (payments.available) – покупатель уходит на страницу банка сразу;
   не отдаёт – тот же способ, но ссылку присылает менеджер. */
const CARD = 'card';
/* Что оплачивается картой (08.12.2026: доставку считает магазин и включает в платёж). paid: 'free' – доставка
   бесплатная (порог или самовывоз), 'with' – в платеже вместе с товарами, 'later' – пункт выдачи ещё не выбран. */
const onlineNote = (paid: 'free' | 'with' | 'later') =>
  STAND
    ? 'Стенд тестовый: оплата не настоящая, деньги не списываются – проверяем только вид и порядок действий'
    : paid === 'free'
      ? 'Картой оплачиваются товары, доставка бесплатная'
      : paid === 'with'
        ? 'Картой оплачивается заказ вместе с доставкой'
        : 'Картой оплачиваются товары, доставку добавим к оплате, когда выберете пункт выдачи';
const PAYMENT = [
  ['card', STAND ? 'Картой, ЮMoney или по телефону (тестовый стенд – без реальной оплаты)' : 'Картой, ЮMoney или по телефону (ЮKassa)'],
  ['dolyami', 'Долями от Т-Банка'],
  ['installment', 'Рассрочка от Т-Банка'],
] as const;

interface Form { name: string; phone: string; email: string; city: string; address: string; delivery: string; payment: string; comment: string; agree: boolean }

/* телефон: маска +7 (XXX) XXX-XX-XX, как в профиле кабинета (LkProfile.tsx); 8… и 9… приводятся к +7 */
function maskPhone(raw: string): string {
  let d = raw.replace(/\D/g, '');
  if (!d) return '';
  if (d.startsWith('8')) d = '7' + d.slice(1);
  if (!d.startsWith('7')) d = '7' + d;
  d = d.slice(0, 11);
  const p = d.slice(1);
  let out = '+7';
  if (p.length) out += ' (' + p.slice(0, 3);
  if (p.length >= 3) out += ')';
  if (p.length > 3) out += ' ' + p.slice(3, 6);
  if (p.length > 6) out += '-' + p.slice(6, 8);
  if (p.length > 8) out += '-' + p.slice(8, 10);
  return out;
}
const phoneOk = (s: string) => /^7\d{10}$/.test(s.replace(/\D/g, ''));
const emailOk = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s.trim());
/* получатель в заказ на сервере (путь Б): менеджер видит контакты в админке магазина, а не только в тексте из вкладки
   покупателя; способы – подписями, как на экране. Сервер принимает строки до 300 знаков (обрезка не режет эмодзи
   пополам: половинка символа – ошибка jsonb), пустые поля не шлём */
const label = (list: readonly (readonly string[])[], code: string) => list.find((x) => x[0] === code)?.[1] ?? code;
/* Выбранная доставка структурно – для заказа на сервере (08.12.2026): по этим полям магазин сам считает цену у СДЭК
   (с наценкой и порогом из своих настроек), кладёт её в сумму платежа и создаёт накладную из админки. Пункт ещё не
   выбран – не шлём: сервер отказал бы «выберите пункт выдачи». */
const deliveryOf = (f: Form, chosen: CdekChoice | null) => {
  if (f.delivery === 'pickup') return { method: 'pickup' as const };
  /* location – код города у службы (CdekChoice.cityId); у chosen.city лежит название, а не объект:
     было chosen.city.id = undefined, поле выпадало из JSON, и сервер отклонял заказ со СДЭК
     («Проверьте имя, телефон и город» – strictObject требует location). Владелец 09.12.2026. */
  if (f.delivery === 'cdek' && chosen?.point) return { method: 'cdek' as const, location: chosen.cityId, point: chosen.point.code };
  return null;
};

const recipientOf = (f: Form, chosen: CdekChoice | null) => {
  /* СДЭК: город и пункт выдачи – выбранные в списке службы, со стоимостью и сроком для менеджера.
     Срочная доставка – поля от руки, выбор пункта к ней не относится. */
  const cdek = f.delivery === 'cdek' ? chosen : null;
  const pickup = f.delivery === 'pickup';
  const sum = cdek?.price ? `, ${cdek.price.priceRub.toLocaleString('ru-RU')} ₽, ${cdekDays(cdek.price)} дн.` : '';
  const r: Record<string, string> = {
    name: f.name.trim(), phone: f.phone.trim(), email: f.email.trim(),
    city: cdek ? cdek.city : pickup ? PICKUP.city : f.city.trim(),
    address: cdek ? `ПВЗ ${cdek.point.code}, ${cdek.point.address}` : pickup ? PICKUP.address : f.address.trim(),
    delivery: pickup ? PICKUP_LINE : label(DELIVERY, f.delivery) + (cdek ? sum : ''),
    payment: label(PAYMENT, f.payment), comment: f.comment.trim(),
  };
  for (const k of Object.keys(r)) {
    if (r[k]) r[k] = r[k].slice(0, 300).replace(/[\uD800-\uDBFF]$/, '');
    else delete r[k];
  }
  return r as { name: string; phone: string } & Record<string, string>;
};

/* обрыв связи до ответа сервера (ShopApiError code 'network') – заказ мог и записаться: повтор с тем же ключом */
const isNetwork = (e: unknown) => (e as { code?: unknown } | null)?.code === 'network';

/* номер заказа: с секундами – два заказа в одну минуту получают разные номера */
function orderNo(d = new Date()): string {
  const z = (n: number) => String(n).padStart(2, '0');
  return `AK-${String(d.getFullYear()).slice(2)}${z(d.getMonth() + 1)}${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}`;
}
/* Попытка оформления (стенд 25.11.2026, перенесено в исходники 02.12.2026): номер и случайный хвост ключа живут,
   пока покупатель не изменил состав заказа, получателя или баллы. Повтор после сбоя идёт с тем же ключом –
   сервер вернёт уже созданный заказ, а не второй. 4xx (кроме 429) – попытка негодная, ключ сбрасывается. */
const attempt: { v: { sig: string; no: string; rnd: string } | null } = { v: null };
const rndHex = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

const Crown = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M2.5 7.5 7.5 12 12 4l4.5 8 5-4.5L19.5 18h-15z" /><rect x="4.5" y="19.3" width="15" height="1.9" rx=".4" /></svg>
);

export default function Order({ catalogHref, policyHref, offerHref, consentHref }: { catalogHref: string; policyHref: string; offerHref: string; consentHref: string }) {
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const [f, setF] = useState<Form>({ name: '', phone: '', email: '', city: '', address: '', delivery: 'cdek', payment: 'card', comment: '', agree: false });
  const [tried, setTried] = useState(false);
  /* выбранный пункт выдачи СДЭК (город, ПВЗ, цена и срок от службы) */
  const [cdek, setCdek] = useState<CdekChoice | null>(null);
  /* пункт выдачи из кабинета (подставляется сам) и галочка «запомнить» для нового пункта – только у вошедшего */
  const [saved, setSaved] = useState<SavedPoint | null>(null);
  const [remember, setRemember] = useState(false);
  /* payOrderId – заказ на сервере, который платится картой; payError – оплата не открылась (заказ записан) */
  /* sent – заказ принят сервером магазина (боевой сайт и стенд): менеджеру он уходит сам.
     Без сервера (демо-показ на Pages) заказ никуда не уходит – экран об этом и говорит. */
  const [done, setDone] = useState<{ no: string; sent?: boolean; total?: number; freeDelivery?: boolean; payNote?: 'free' | 'with' | 'later'; lk?: boolean; payOrderId?: string; payError?: string; payStand?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  /* оплата открывается сама сразу после оформления: пока идёт переход в банк, кнопки оплаты на экране нет
     (владелец 09.12.2026: отдельная кнопка не нужна). Кнопка остаётся только для возврата «назад» и после сбоя. */
  const [autoPay, setAutoPay] = useState(false);
  /* «оплатить баллами» – тот же выбор, что галочка в корзине (cartPoints.ts): поставили там – здесь уже отмечено */
  const [usePoints, setUsePoints] = useState(usePointsChoice.peek());
  useEffect(() => setUsePointsChoice(usePoints), [usePoints]);
  /* сколько баллов списать: null – максимум, что можно (баланс и не больше доли списания программы) */
  const [pointsReq, setPointsReq] = useState<number | null>(null);
  const [q, setQ] = useState<QuoteView | null>(null);
  const [lkError, setLkError] = useState('');
  /* заказ не ушёл на сервер – текст под кнопкой, корзина остаётся полной */
  const [sendError, setSendError] = useState('');
  /* оформленный заказ переживает обновление страницы – но только пока покупатель не положил в корзину новое:
     иначе вместо формы нового заказа снова показывался бы старый «Заказ оформлен» (баг 22.10.2026) */
  useEffect(() => {
    const restore = () => {
      try {
        const last = JSON.parse(sessionStorage.getItem(LAST) || 'null');
        if (last?.no && cart.value.length === 0) setDone(last);
        else sessionStorage.removeItem(LAST);
      } catch {}
    };
    restore();
    /* «назад» со страницы ЮKassa из кэша браузера: экран заказа и кнопка «Оплатить картой» – снова доступны */
    const back = (e: PageTransitionEvent) => e.persisted && (setBusy(false), setAutoPay(false), restore());
    addEventListener('pageshow', back);
    return () => removeEventListener('pageshow', back);
  }, []);
  const set = (k: keyof Form) => (e: Event) => {
    const t = e.target as HTMLInputElement;
    setF({ ...f, [k]: t.type === 'checkbox' ? t.checked : t.value });
  };
  const items = ready ? cart.value : [];
  const loggedIn = ready && snap.value.email !== null;
  const lkLines = () => items.map((i) => ({ productId: lineId(i.uid, i.size), qty: i.qty }));
  const lineKey = items.map((i) => `${i.id}*${i.qty}`).join(',');
  /* есть ли оплата картой онлайн: сервер магазина сказал «есть» (гостю тоже – заказ без входа пишется на сервере).
     На тестовом стенде (владелец 07.12.2026) способ показываем всегда, но в банк не идём: стенд нужен для проверки
     функционала и вида, реальных платежей на нём нет. */
  const [card, setCard] = useState(STAND);
  useEffect(() => {
    if (STAND) return setCard(true);
    if (!API_MODE) return setCard(false);
    let live = true;
    /* спрашиваем сервер магазина напрямую (pay.ts): на бою кабинет скрыт и его движок не открывается */
    cardAvailable()
      .then((ok) => live && setCard(ok))
      .catch(() => live && setCard(false));
    return () => {
      live = false;
    };
  }, [loggedIn]);
  /* оплата идёт прямо на сайте, когда магазин её отдаёт и выбран первый способ (ЮKassa) */
  const online = card && f.payment === CARD;
  /* переход на страницу ЮKassa; не открылась – текст ошибки, заказ уже записан */
  const payNow = async (orderId: string): Promise<string | null> => {
    /* стенд: в банк не ходим – показываем, что оплата «как бы» прошла, деньги не списываются */
    if (STAND) return 'Стенд тестовый: реальная оплата отключена, заказ записан';
    try {
      location.assign(await startPayment(orderId));
      return null;
    } catch (e) {
      return e instanceof Error && e.message ? e.message : 'Оплата не открылась';
    }
  };
  useEffect(() => {
    if (!loggedIn || !API_MODE) return setSaved(null);
    let live = true;
    savedCdekPoint().then((p) => live && setSaved(p));
    return () => {
      live = false;
    };
  }, [loggedIn]);
  const newPoint = loggedIn && API_MODE && !!cdek && cdek.point.code.toUpperCase() !== saved?.code;
  /* расчёт баллов кабинета: сколько можно списать и сколько начислим – только для вошедшего */
  useEffect(() => {
    if (!loggedIn || !items.length || done) {
      setQ(null);
      return;
    }
    let live = true;
    getShop()
      .then((shop) => shop.quote({ lines: lkLines(), usePoints, points: pointsReq ?? undefined }))
      .then((r) => live && (setQ(r), setLkError('')))
      .catch((e: unknown) => live && (setQ(null), setLkError(e instanceof Error ? e.message : 'Кабинет не ответил')));
    return () => {
      live = false;
    };
  }, [loggedIn, lineKey, usePoints, pointsReq, !!done]);
  /* Промокод (владелец 15.12.2026): скидку считает сервер магазина (promo.ts). Сумма ниже – предпросмотр,
     итог заказа и отказ по коду – в ответе сервера при оформлении. */
  const pr = promoResult.value;
  const promo = ready && promoCode.value && pr?.ok ? pr : null;
  /* код без баллов: сервер отказал бы «С этим промокодом нельзя платить баллами» – галочку снимаем сами */
  const promoNoPoints = !!promo && !promo.combineWithBonuses;
  useEffect(() => {
    if (promoNoPoints && usePoints) setUsePoints(false);
  }, [promoNoPoints, usePoints]);
  /* скидка за сумму заказа (Артём 19.12.2026, volume.ts): расчёт кабинета её уже вычел, если сервер её знает (volumeRub в
     ответе); демо и старый сервер – не знают, вычитаем сами */
  const vol = volumeOf(ready ? cartTotal.value : 0, VOLUME_STEPS);
  const qVol = q ? (q as { volumeRub?: unknown; volumePercent?: unknown }) : null;
  const qHasVol = !!qVol && typeof qVol.volumeRub === 'number';
  /* сервер знает скидку – показываем его цифры: строка и «Итого» не разойдутся, даже если правила на сервере другие */
  if (loggedIn && qHasVol) Object.assign(vol, { rub: qVol!.volumeRub as number, percent: Number(qVol!.volumePercent) || 0 });
  /* начислим – с денег за товары после скидки и промокода (так считает сервер, quote.ts); у вошедшего – расчёт кабинета */
  const earn = q ? q.earn : earnFor(ready ? Math.max(0, cartTotal.value - vol.rub - promoItemsDiscount.value) : 0);
  /* бесплатная доставка – по сумме к оплате после скидки, промокода и баллов (владелец 16.11.2026; так же сервер, quote.ts) */
  const payable = Math.max(0, (loggedIn && q ? q.payRub - (qHasVol ? 0 : vol.rub) : ready ? cartTotal.value - vol.rub : 0) - promoItemsDiscount.value);
  const freeNow = isFreeDelivery(payable);
  /* Доставка в сумме заказа (владелец 08.12.2026: «доставка должна считаться в общую сумму заказа справа»):
     самовывоз – бесплатно, СДЭК – тариф службы с наценкой, а от порога – бесплатно. Пункт ещё не выбран – цены нет. */
  const deliveryRub = f.delivery === 'pickup' || freeNow ? 0 : (cdek?.price?.priceRub ?? null);
  /* код на доставку: сервер посчитал скидку по цене доставки из promoExtra, больше цены она не бывает */
  const promoDeliveryRub = promo?.target === 'delivery' && deliveryRub ? Math.min(promo.discountRub, deliveryRub) : 0;
  const totalRub = payable + (deliveryRub ?? 0) - promoDeliveryRub;
  /* телефон (лимит «на покупателя») и цена доставки – в проверку кода; смена – пересчёт в promo.ts */
  const promoPhone = phoneOk(f.phone) ? f.phone.replace(/\D/g, '') : '';
  useEffect(() => {
    promoExtra.value = { ...(promoPhone ? { phone: promoPhone } : {}), ...(deliveryRub !== null ? { deliveryRub } : {}) };
  }, [promoPhone, deliveryRub]);
  const paidNote: 'free' | 'with' | 'later' = deliveryRub === null ? 'later' : deliveryRub === 0 ? 'free' : 'with';

  if (!ready) return <p class="pp__hint">Загружаем корзину…</p>;

  /* Заказ принят сервером: менеджеру он уходит сам (уведомление магазина), покупателю – благодарность.
     Текст заказа и кнопки «Отправить в Telegram» нужны только демо-сборке без сервера. */
  if (done?.sent) {
    return (
      <div class="done" aria-live="polite">
        <h2 class="h2">Спасибо за заказ!</h2>
        <p>
          Заказ <b>{done.no}</b> принят
          {done.total ? <> на сумму <b>{fmt(done.total)}</b>{done.payNote === 'later' ? ' без доставки' : ''}</> : ''}.
        </p>
        {/* автопереход в банк: экран «спасибо» виден долю секунды – ничего про оплату на нём не пишем */}
        {done.payOrderId && !(autoPay && !done.payError) && (
          <div class="order__pay">
            {done.payError && <p class="field__err" role="alert">Оплата картой не открылась: {done.payError}</p>}
            {done.payStand ? (
              <p class="pp__hint">Стенд тестовый: реальная оплата отключена, заказ записан.</p>
            ) : (
              <p>
                <button
                  type="button"
                  class="btn btn--solid"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    const err = await payNow(done.payOrderId!);
                    if (err !== null) (setDone({ ...done, payError: err }), setBusy(false));
                  }}
                >
                  {busy ? 'Открываем оплату…' : done.payError ? 'Оплатить ещё раз' : 'Оплатить картой'}
                </button>
              </p>
            )}
            {!done.payStand && <p class="pp__hint">{onlineNote(done.payNote ?? 'later')}.</p>}
          </div>
        )}
        <p>
          Менеджер свяжется с вами, подтвердит наличие размеров, {done.freeDelivery ? 'оформит бесплатную доставку' : done.payNote === 'with' ? 'оформит доставку' : 'посчитает доставку'}
          {done.payOrderId ? '.' : ' и пришлёт ссылку на оплату.'}
        </p>
        {done.lk && <p class="pp__hint">Заказ и баллы за него видны в <a class="order__lk" href={v1url('account/orders')}>личном кабинете</a>.</p>}
        <p><a class="btn" href={catalogHref}>Вернуться в каталог</a></p>
        <p class="pp__hint">Вопросы по заказу: <a href={ORDER_PHONE.href}>{ORDER_PHONE.text}</a>.</p>
      </div>
    );
  }

  /* Демо-показ без сервера (GitHub Pages): отправлять заявку некуда и вручную её не шлют –
     показываем, что заказ не ушёл. Боевой сайт и стенд работают через сервер (ветка done.sent выше). */
  if (done) {
    return (
      <div class="done">
        <h2 class="h2">Это демонстрационный показ</h2>
        <p>Заказ <b>{done.no}</b> здесь никуда не отправляется: показ сайта работает без сервера магазина.</p>
        <p>Чтобы оформить заказ по-настоящему, напишите или позвоните: <a href={ORDER_PHONE.href}>{ORDER_PHONE.text}</a>.</p>
        <p><a class="btn" href={catalogHref}>Вернуться в каталог</a></p>
      </div>
    );
  }

  if (!items.length)
    return (
      <div class="dr__empty">
        <p class="dr__empty-title">В корзине пока пусто</p>
        <p>Выберите вещь и размер в каталоге – и возвращайтесь сюда.</p>
        <a class="btn btn--solid" href={catalogHref}>В каталог</a>
      </div>
    );

  const errs = {
    name: f.name.trim().length < 2 && 'Как к вам обращаться?', // сервер: имя получателя от 2 знаков
    phone: !phoneOk(f.phone) && 'Нужен телефон для связи',
    email: !emailOk(f.email) && 'Нужна почта – на неё придёт чек',
    city: f.delivery === 'pickup' ? false : (f.delivery === 'cdek' ? !cdek : !f.city.trim()) && (f.delivery === 'cdek' ? 'Выберите город и пункт выдачи СДЭК' : 'Укажите город'),
    agree: !f.agree && 'Нужно согласие на обработку данных',
  };
  const bad = Object.values(errs).some(Boolean);

  const submit = async (e: Event) => {
    e.preventDefault();
    setTried(true);
    if (bad || busy) return;
    /* Режим API (стенд и бой): заказ пишется в базу магазина и уходит менеджеру сам – уведомлением магазина.
       Вошедший идёт через движок кабинета (баллы), гость – через /api/guest-orders (docs/server/README.md).
       Без сервера (демо-показ на Pages) заказ никуда не уходит – ветка ниже только показывает это. */
    if (API_MODE) {
      /* промокод – в заказ; сменили код – новая попытка с новым ключом (тело заказа другое) */
      const code = promoCode.value || undefined;
      const sig = JSON.stringify([lkLines(), recipientOf(f, cdek), deliveryOf(f, cdek), usePoints, pointsReq, code ?? '']);
      const a = attempt.v?.sig === sig ? attempt.v : (attempt.v = { sig, no: orderNo(), rnd: rndHex() });
      const no = a.no;
      const delivery = deliveryOf(f, cdek);
      let payRub = cartTotal.value;
      let payOrderId: string | undefined;
      setBusy(true);
      setSendError('');
      try {
        if (loggedIn) {
          const shop = await getShop();
          const input: Parameters<ShopApi['placeOrder']>[0] & { idempotencyKey?: string } = {
            lines: lkLines(),
            usePoints,
            points: pointsReq ?? undefined,
            meta: { externalNum: no, attribution: orderAttribution() } as { externalNum: string },
            idempotencyKey: `ak:${no}:${a.rnd}`,
            recipient: recipientOf(f, cdek),
            ...(code ? { promoCode: code } : {}),
            /* самовывоза в типе движка нет (там только службы и курьер магазина) – сервер пишет такой выбор
               в заказ как есть, цены у него нет */
            ...(delivery ? { delivery: delivery as unknown as NonNullable<Parameters<ShopApi['placeOrder']>[0]['delivery']> } : {}),
          };
          let placed;
          try {
            placed = await shop.placeOrder(input);
          } catch (e) {
            if (!isNetwork(e)) throw e;
            placed = await shop.placeOrder(input); // один повтор при обрыве – тот же ключ
          }
          payRub = placed.payRub;
          if (online) payOrderId = placed.orderId;
          /* заказ записан – пункт в кабинет; не сохранился – заказу это не мешает */
          if (newPoint && remember && cdek && f.delivery === 'cdek') await Promise.race([saveCdekPoint(cdek.city, cdek.point).catch(() => undefined), new Promise((r) => setTimeout(r, 3000))]);
        } else {
          const r = await fetch('/api/guest-orders', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'content-type': 'application/json', 'idempotency-key': `guest:${no}:${a.rnd}` },
            body: JSON.stringify({
              lines: lkLines(),
              meta: { externalNum: no, attribution: orderAttribution() },
              recipient: recipientOf(f, cdek),
              ...(delivery ? { delivery } : {}),
              ...(code ? { promoCode: code } : {}),
              consent: { pdn: true },
            }),
          });
          const body = (await r.json().catch(() => null)) as { orderId?: string; payRub?: number; message?: string } | null;
          if (!r.ok || !body?.orderId) {
            /* 4xx кроме 429 – эти данные сервер не примет и при повторе: следующая отправка берёт новый номер */
            if (r.status >= 400 && r.status < 500 && r.status !== 429) attempt.v = null;
            throw new Error(r.status === 429 ? 'Слишком много попыток – подождите минуту' : (r.status < 500 && body?.message) || '');
          }
          payRub = body.payRub ?? cartTotal.value;
          if (online) payOrderId = body.orderId;
        }
      } catch (e) {
        /* ключ попытки держим: повтор вернёт тот же заказ, а не второй */
        setSendError(e instanceof Error && e.message && !isNetwork(e) ? e.message : 'Не удалось отправить заказ – попробуйте ещё раз. Товары в корзине сохранены.');
        setBusy(false);
        /* отказ мог быть по коду (кончился лимит, истёк срок) – поле промокода покажет причину и «Убрать» */
        if (code) void recheckPromo();
        return;
      }
      setBusy(false);
      attempt.v = null;
      /* порог бесплатной доставки – по деньгам за товары; payRub с сервера уже с доставкой, по нему порог не считать */
      const freeDelivery = freeNow;
      const order = { no, sent: true, total: payRub, freeDelivery, payNote: paidNote, lk: loggedIn, ...(payOrderId ? { payOrderId } : {}) };
      /* заказ отправлен – «покупка» в Метрике (оплата у ALEX KROWN – после, у менеджера или картой) */
      ecPurchase(no, items.map((i) => ({ uid: i.uid, title: i.title, price: i.price, size: i.size, qty: i.qty })), Math.max(0, cartTotal.value - vol.rub - promoItemsDiscount.value)); // выручка – за вычетом скидки за сумму и промокода
      try {
        sessionStorage.setItem(LAST, JSON.stringify(order));
      } catch {}
      clearCart();
      dropPromo(); // код ушёл в этот заказ – следующий заказ без него
      setDone(order);
      scrollTo({ top: 0, behavior: 'smooth' });
      if (payOrderId && STAND) {
        /* стенд: в банк не идём – говорим об этом на экране заказа, кнопки оплаты нет */
        const stand = { ...order, payStand: true };
        setDone(stand);
        try {
          sessionStorage.setItem(LAST, JSON.stringify(stand));
        } catch {}
        return;
      }
      if (payOrderId) {
        setBusy(true);
        setAutoPay(true);
        const err = await payNow(payOrderId);
        if (err === null) return;
        setBusy(false);
        setAutoPay(false);
        const failed = { ...order, payError: err };
        setDone(failed);
        try {
          sessionStorage.setItem(LAST, JSON.stringify(failed));
        } catch {}
      }
      return;
    }
    const d = new Date();
    const no = `AK-${d.getFullYear().toString().slice(2)}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}${String(d.getSeconds()).padStart(2, '0')}`; // с секундами: два заказа в одну минуту – разные номера
    /* демо-показ: сюда попадаем только без сервера (API_MODE выше вернулся). Заказ кладём в демо-кабинет,
       чтобы были видны баллы; сбой кабинета – порог бесплатной доставки по полной сумме */
    let inLk = false;
    let payOrderId: string | undefined; // заказ на сервере для оплаты картой
    let payRub = cartTotal.value; // к оплате деньгами – по ней порог бесплатной доставки
    if (loggedIn) {
      setBusy(true);
      try {
        const shop = await getShop();
        /* idempotencyKey – ключ попытки оформления (фасад createApiShop shop-modules, путь Б): повтор с ним вернёт уже
           созданный заказ, а не второй. В shop-engine.d.ts его пока нет (старая копия движка) – объект с полем сверх типа */
        const input: Parameters<ShopApi['placeOrder']>[0] & { idempotencyKey?: string } = {
          lines: lkLines(),
          usePoints,
          points: pointsReq ?? undefined,
          meta: { externalNum: no, attribution: orderAttribution() } as { externalNum: string },
          ...(API_MODE ? { idempotencyKey: `ak:${no}`, recipient: recipientOf(f, cdek) } : {}),
        };
        let placed;
        try {
          placed = await shop.placeOrder(input);
        } catch (e) {
          if (!API_MODE || !isNetwork(e)) throw e;
          placed = await shop.placeOrder(input); // один повтор при обрыве – тот же ключ
        }
        payRub = placed.payRub;
        inLk = true; // номер в кабинете – тот же AK-…, менеджеру отдельной строкой не нужен
        if (online && API_MODE) payOrderId = placed.orderId;
      } catch {
        payRub = cartTotal.value; // демо-кабинет не ответил – порог по полной сумме
      }
      setBusy(false);
    }
    const freeDelivery = isFreeDelivery(payRub);
    /* Демо-показ: заказа нет ни у менеджера, ни в Метрике – «покупку» не отправляем. В sessionStorage
       кладём только номер и признаки экрана: данные покупателя там не нужны и храниться не должны. */
    const order = { no, freeDelivery, lk: inLk, ...(payOrderId ? { payOrderId } : {}) };
    try {
      sessionStorage.setItem(LAST, JSON.stringify(order));
    } catch {}
    clearCart(); // заказ оформлен – корзина пуста, следующий товар идёт в новый заказ
    setDone(order); // экран «оформлен» – и пока открывается оплата картой (кнопка «Открываем оплату…»)
    scrollTo({ top: 0, behavior: 'smooth' });
    if (payOrderId) {
      // картой: сразу на страницу ЮKassa (текст заказа для менеджера уже в sessionStorage – его покажет страница итога)
      setBusy(true);
      const err = await payNow(payOrderId);
      if (err === null) return;
      setBusy(false);
      const failed = { ...order, payError: err };
      setDone(failed);
      try {
        sessionStorage.setItem(LAST, JSON.stringify(failed));
      } catch {}
    }
  };

  const err = (k: keyof typeof errs) => tried && errs[k] && <span class="field__err">{errs[k]}</span>;

  return (
    <div class="order">
      <form class="form" onSubmit={submit} noValidate>
        <fieldset>
          <legend>Контакты</legend>
          <label class="field">Имя<input value={f.name} onInput={set('name')} autocomplete="name" required />{err('name')}</label>
          <label class="field">Телефон<input value={f.phone} onInput={(e) => setF({ ...f, phone: maskPhone((e.target as HTMLInputElement).value) })} type="tel" inputMode="tel" autocomplete="tel" placeholder="+7 (___) ___-__-__" required />{err('phone')}</label>
          <label class="field">Почта (для получения чека)<input value={f.email} onInput={set('email')} type="email" autocomplete="email" required />{err('email')}</label>
        </fieldset>
        <fieldset>
          <legend>Доставка</legend>
          {DELIVERY.map(([v, t, s]) => (
            <label class="radio"><input type="radio" name="delivery" value={v} checked={f.delivery === v} onChange={set('delivery')} /><span>{t}<small>{s}</small></span></label>
          ))}
          {f.delivery === 'pickup' ? (
            <div class="pickup">
              <p><strong>{PICKUP.city}, {PICKUP.address}</strong></p>
              <p>{PICKUP.hours}. Менеджер напишет, когда заказ будет готов.</p>
              <p>{PICKUP.phones.map((t, i) => (<>{i > 0 && ', '}<a href={`tel:${t.replace(/\D/g, '')}`}>{t}</a></>))}</p>
              <p><a href={PICKUP_MAP} target="_blank" rel="noopener">Показать на карте</a></p>
            </div>
          ) : f.delivery === 'cdek' ? (
            <>
              <CdekDelivery qty={items.reduce((a, i) => a + i.qty, 0) || 1} free={freeNow} invalid={tried} saved={saved} onChange={setCdek} />
              {newPoint && (
                <label class="radio">
                  <input type="checkbox" checked={remember} onChange={(e) => setRemember((e.target as HTMLInputElement).checked)} />
                  <span>Запомнить этот пункт выдачи – подставим его в следующий заказ</span>
                </label>
              )}
              {loggedIn && cdek && saved && cdek.point.code.toUpperCase() === saved.code && <p class="field__hint">Пункт выдачи из личного кабинета – можно выбрать другой</p>}
              {err('city')}
            </>
          ) : (
            <>
              <label class="field">Город<input value={f.city} onInput={set('city')} autocomplete="address-level2" required />{err('city')}</label>
              <label class="field">Адрес доставки<input value={f.address} onInput={set('address')} autocomplete="street-address" /></label>
            </>
          )}
        </fieldset>
        <fieldset>
          <legend>Оплата</legend>
          {PAYMENT.map(([v, t]) => (
            <label class="radio"><input type="radio" name="payment" value={v} checked={f.payment === v} onChange={set('payment')} /><span>{t}<small>{v === CARD && card ? `Сразу на сайте. ${onlineNote(paidNote)}` : 'Ссылку на оплату пришлёт менеджер после подтверждения заказа'}</small></span></label>
          ))}
          {/* промокод – в форме, а не в итоге справа: на телефоне итог стоит ниже кнопки заказа */}
          <PromoField />
          {loggedIn && (
            <div class="order__pts">
              <label class="radio">
                <input type="checkbox" checked={usePoints} disabled={!q || promoNoPoints || (q.maxPoints === 0 && !usePoints)} onChange={(e) => setUsePoints((e.target as HTMLInputElement).checked)} />
                <span>
                  Оплатить баллами{API_MODE ? '' : ' (демо)'}{q ? ` – на счету ${snap.value.available.toLocaleString('ru-RU')}, к этому заказу можно до ${q.maxPoints.toLocaleString('ru-RU')} (не больше ${PROGRAM.maxRedeemPercent}% суммы)` : ''}
                  <small>
                    {promoNoPoints
                      ? 'С этим промокодом нельзя платить баллами. Уберите промокод, если хотите списать баллы.'
                      : API_MODE
                      ? 'Баллы спишутся, когда магазин подтвердит оплату; отмените заказ – вернутся на счёт.'
                      : 'Демо-кабинет: баллы хранятся в этом браузере, менеджер их не списывает – итог заказа не меняется.'}
                  </small>
                </span>
              </label>
              {usePoints && !promoNoPoints && q && q.maxPoints > 0 && (
                <div class="order__pts-amount">
                  <label class="field">Сколько баллов списать
                    <input
                      type="number"
                      inputMode="numeric"
                      min={0}
                      max={q.maxPoints}
                      step={1}
                      value={Math.min(pointsReq ?? q.maxPoints, q.maxPoints)}
                      onInput={(e) => {
                        const v = (e.target as HTMLInputElement).value;
                        // пусто – 0; иначе целое от 0 до максимума (больше движок всё равно не спишет); корзина уменьшилась – на экране новый максимум
                        setPointsReq(v === '' ? 0 : Math.max(0, Math.min(q.maxPoints, Math.floor(Number(v)) || 0)));
                      }}
                    />
                  </label>
                  <button type="button" class="btn" onClick={() => setPointsReq(null)}>Максимум – {q.maxPoints.toLocaleString('ru-RU')}</button>
                </div>
              )}
              {lkError && <p class="field__err" role="alert">{lkError}</p>}
            </div>
          )}
          <label class="field">Комментарий<textarea rows={3} value={f.comment} onInput={set('comment')} /></label>
        </fieldset>
        <label class="radio">
          <input type="checkbox" checked={f.agree} onChange={set('agree')} />
          <span>
            {/* 152-ФЗ ст. 9 (с 01.09.2025): согласие на обработку ПДн – отдельно от других документов */}
            {/* 17.11.2026: текст – часть подписи галочки (клик ставит галочку), ссылка на текст согласия – отдельно и подчёркнута */}
            Даю согласие на обработку персональных данных (<a href={consentHref} target="_blank" rel="noopener" class="consent-link" onClick={(e) => e.stopPropagation()}>текст согласия</a>)
            {err('agree') && <> {err('agree')}</>}
          </span>
        </label>
        {/* кнопка активна всегда: нажатие без галочки и полей показывает, что заполнить (17.11.2026) */}
        <button type="submit" class="btn btn--solid" disabled={busy}>{busy ? 'Отправляем заказ…' : online ? 'Оплатить картой' : 'Оформить заказ'}</button>
        {online && <p class="pp__hint">{onlineNote(paidNote)}.</p>}
        {tried && bad && <p class="field__err" role="alert">Проверьте отмеченные поля</p>}
        {sendError && <p class="field__err" role="alert">{sendError} Или позвоните: <a href={ORDER_PHONE.href}>{ORDER_PHONE.text}</a>.</p>}
        <p class="pp__hint">Нажимая «{online ? 'Оплатить картой' : 'Оформить заказ'}», вы принимаете условия <a href={offerHref} target="_blank" rel="noopener">договора оферты</a> и <a href={policyHref} target="_blank" rel="noopener">политики конфиденциальности</a>.</p>
      </form>

      <aside class="summary" aria-label="Ваш заказ">
        <p class="dr__title">Ваш заказ</p>
        <ul class="dr__list">
          {items.map((i) => (
            <li class="dr__item" key={i.id}>
              <a href={i.path} class="dr__img"><img src={i.img} alt={i.title} width="72" height="96" loading="lazy" /></a>
              <div class="dr__info">
                <a href={i.path} class="dr__name">{i.title}</a>
                {i.size && <span class="dr__size">Размер {i.size}</span>}
                <div class="dr__row">
                  <div class="qty" role="group" aria-label={`Количество: ${i.title}`}>
                    <button type="button" aria-label="Меньше" onClick={() => setQty(i.id, i.qty - 1)}>−</button>
                    <span>{i.qty}</span>
                    <button type="button" aria-label="Больше" disabled={i.qty >= MAX_QTY} onClick={() => setQty(i.id, i.qty + 1)}>+</button>
                  </div>
                  <b>{fmt(i.price * i.qty)}</b>
                </div>
              </div>
              <button type="button" class="dr__del" aria-label={`Удалить: ${i.title}`} onClick={() => removeFromCart(i.id)}>×</button>
            </li>
          ))}
        </ul>
        <p class="dr__total"><span>Товары</span><b>{fmt(cartTotal.value)}</b></p>
        {vol.rub > 0 && (
          <p class="dr__total dr__total--sub"><span>Скидка за сумму заказа {pct(vol.percent)}</span><b>−{fmt(vol.rub)}</b></p>
        )}
        {promoItemsDiscount.value > 0 && (
          <p class="dr__total dr__total--sub"><span>Скидка по промокоду</span><b>−{fmt(promoItemsDiscount.value)}</b></p>
        )}
        <p class="dr__total dr__total--sub">
          <span>Доставка</span>
          <b>{deliveryRub === 0 ? 'бесплатно' : deliveryRub === null ? '—' : fmt(deliveryRub)}</b>
        </p>
        {promoDeliveryRub > 0 && (
          <p class="dr__total dr__total--sub"><span>Скидка на доставку</span><b>−{fmt(promoDeliveryRub)}</b></p>
        )}
        {loggedIn && q && q.pointsUsed > 0 && (
          <dl class="order__sum-pts">
            <div><dt>Баллами{API_MODE ? '' : ' (демо)'}</dt><dd>−{q.pointsUsed.toLocaleString('ru-RU')}</dd></div>
            <div><dt>{API_MODE ? 'К оплате' : 'С баллами (демо)'}</dt><dd>{fmt(q.payRub)}</dd></div>
          </dl>
        )}
        <p class="dr__total dr__total--big">
          <span>Итого</span>
          <b>{deliveryRub === null ? `${fmt(totalRub)} + доставка` : fmt(totalRub)}</b>
        </p>
        {!HIDE_LK && earn > 0 && (
          <p class="order__earn">
            <Crown />
            <span>
              {!loggedIn && <><a href={v1url('account')}>Войдите</a> – </>}
              начислим +{earn.toLocaleString('ru-RU')} {pointsWord(earn)}{loggedIn && !API_MODE ? ' (демо)' : ''} на следующий заказ
            </span>
          </p>
        )}
        {f.delivery === 'pickup' ? (
          <p class="dr__note dr__free">Самовывоз – бесплатно: {PICKUP.city}, {PICKUP.address}.</p>
        ) : freeNow ? (
          <p class="dr__note dr__free">Доставка СДЭК – бесплатно: к оплате от {fmt(FREE_DELIVERY_FROM)}.</p>
        ) : (
          <p class="dr__note">
            {cartTotal.value >= FREE_DELIVERY_FROM
              ? `С баллами к оплате меньше ${fmt(FREE_DELIVERY_FROM)} – доставка СДЭК по тарифам службы. Спишите меньше баллов – и доставка станет бесплатной.`
              : `До бесплатной доставки – ${fmt(toFreeDelivery(payable))}.${deliveryRub === null ? ' Сейчас доставка по тарифам СДЭК: цена появится в сумме заказа, когда выберете пункт выдачи.' : ' Доставка СДЭК – по тарифам службы, она уже в сумме заказа.'}`}
          </p>
        )}
        {/* Артём 16.12.2026: доставка – отдельно от товаров, баллами её не оплатить (сумма и списание – ТЕХДОЛГ 16.12) */}
        {f.delivery !== 'pickup' && !freeNow && !HIDE_LK && <p class="dr__note">Баллами оплачиваются только товары – доставку оплачиваете отдельно, баллы на неё не списываются.</p>}
      </aside>
    </div>
  );
}
