import { signal, computed, effect } from '@preact/signals';
import { cart } from './store';
import { API_MODE } from './loyalty';

/* Промокод в корзине (владелец 15.12.2026: «на всех товарах в корзине поле промокода, и оно действовало»).
   Скидку считает сервер магазина: здесь – только предпросмотр (POST /api/promo/check, цены и разделы – из каталога
   сервера) и код, который уйдёт в заказ. Итог заказа, лимиты и резерв кода – при оформлении, там же отказ текстом.
   Код живёт между страницами (localStorage): ввели в корзине – он же в оформлении. Без сервера (демо на Pages) поля нет. */

export const PROMO_ON = API_MODE;
const KEY = 'ak_v1_promo';
const isBrowser = typeof window !== 'undefined';

export type PromoCheck =
  | { ok: true; code: string; target: 'items' | 'delivery'; discountRub: number; subtotalRub: number; lines: { productId: string; discountRub: number }[]; combineWithBonuses: boolean }
  | { ok: false; reason: string; message: string };

function load(): string {
  if (!isBrowser) return '';
  try {
    return localStorage.getItem(KEY) || '';
  } catch {
    return '';
  }
}

/** Применённый код (как его вернул сервер); пусто – промокода нет. */
export const promoCode = signal<string>(load());
/** Последний ответ сервера по применённому коду; null – ещё не проверяли. */
export const promoResult = signal<PromoCheck | null>(null);
export const promoBusy = signal(false);
/** Телефон и цена доставки из оформления: с ними сервер проверит лимит «на покупателя» и посчитает код на доставку.
    Общие для всех проверок – пересчёт при смене корзины их не теряет. В корзине – пусто. */
export const promoExtra = signal<{ phone?: string; deliveryRub?: number }>({});
/** Скидка на товары для показа итога (на доставку – отдельно, её цену знает оформление). */
export const promoItemsDiscount = computed(() => {
  const r = promoResult.value;
  return promoCode.value && r?.ok && r.target === 'items' ? r.discountRub : 0;
});

function remember(code: string) {
  promoCode.value = code;
  try {
    if (code) localStorage.setItem(KEY, code);
    else localStorage.removeItem(KEY);
  } catch {}
}

/* номер последней проверки: ответы приходят не по порядку (сменили корзину, потом телефон) – берём только свежий */
let seq = 0;

const linesOf = () => cart.value.map((i) => ({ productId: i.id, qty: i.qty }));

/** Спросить сервер про код для текущей корзины. Сеть и сбой – ответ «не проверить», код не теряем. */
export async function checkPromo(code: string, extra: { phone?: string; deliveryRub?: number } = promoExtra.peek()): Promise<PromoCheck> {
  const lines = linesOf();
  if (!lines.length) return { ok: false, reason: 'cart.empty', message: 'Корзина пуста' };
  try {
    const r = await fetch('/api/promo/check', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code, lines: lines.slice(0, 50), ...(extra.phone ? { phone: extra.phone } : {}), ...(extra.deliveryRub !== undefined ? { deliveryRub: Math.round(extra.deliveryRub) } : {}) }),
    });
    if (r.status === 429) return { ok: false, reason: 'rate', message: 'Слишком много попыток – подождите минуту' };
    const body = (await r.json().catch(() => null)) as PromoCheck | null;
    if (!r.ok || !body || typeof body.ok !== 'boolean') return { ok: false, reason: 'network', message: 'Не удалось проверить промокод – попробуйте ещё раз' };
    return body;
  } catch {
    return { ok: false, reason: 'network', message: 'Не удалось проверить промокод – проверьте интернет' };
  }
}

/** Применить код из поля: подошёл – запоминаем, не подошёл – текст отказа, прежний код снимаем. */
export async function applyPromo(raw: string, extra?: { phone?: string; deliveryRub?: number }): Promise<PromoCheck> {
  const code = raw.replace(/\s+/g, '').toUpperCase();
  const my = ++seq;
  promoBusy.value = true;
  const r = await checkPromo(code, extra);
  promoBusy.value = false;
  if (my !== seq) return r; // пока ждали ответа, начата новая проверка – её ответ и покажем
  promoResult.value = r;
  if (r.ok) remember(r.code);
  else if (r.reason !== 'network' && r.reason !== 'rate') remember('');
  return r;
}

export function dropPromo() {
  seq++;
  remember('');
  promoResult.value = null;
}

/** Пересчитать применённый код (корзина изменилась, в оформлении введён телефон или выбрана доставка). Код не
    снимаем: товары поменяли – покупатель увидит, что код больше не действует, и решит сам. */
export async function recheckPromo(extra?: { phone?: string; deliveryRub?: number }): Promise<void> {
  const code = promoCode.value;
  if (!code) return;
  const my = ++seq;
  const r = await checkPromo(code, extra);
  if (my === seq && promoCode.value === code) promoResult.value = r;
}

/* корзина, телефон или доставка изменились – пересчёт с паузой (кнопки «+» и «−» жмут подряд) */
if (isBrowser && PROMO_ON) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let first = true;
  effect(() => {
    void cart.value;
    void promoExtra.value;
    if (!promoCode.peek()) return;
    clearTimeout(timer);
    timer = setTimeout(() => void recheckPromo(), first ? 0 : 500);
    first = false;
  });
  /* код применили или убрали в другой вкладке – здесь прежний ответ не годится: проверяем заново */
  addEventListener('storage', (e) => {
    if (e.key !== KEY) return;
    seq++;
    promoCode.value = e.newValue || '';
    promoResult.value = null;
    void recheckPromo();
  });
}
