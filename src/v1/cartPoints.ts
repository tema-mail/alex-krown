/* Списание баллов из корзины (Артём 16.12.2026: «в корзине не вижу возможность списать баллы»). Галочка в корзине и
   галочка «Оплатить баллами» в оформлении – один выбор: корзина ставит, оформление подхватывает и может снять.
   Сколько спишется точно, считает сервер магазина при оформлении (quote); в корзине – оценка по балансу и доле программы. */
import { signal } from '@preact/signals';
import { PROGRAM } from './loyalty';
import { promoCode, promoResult } from './promo';

const KEY = 'ak_v1_use_points';
const load = () => {
  try {
    return sessionStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
};

/** Покупатель хочет оплатить заказ баллами. Живёт до закрытия вкладки. */
export const usePointsChoice = signal<boolean>(load());

export function setUsePointsChoice(on: boolean) {
  usePointsChoice.value = on;
  try {
    if (on) sessionStorage.setItem(KEY, '1');
    else sessionStorage.removeItem(KEY);
  } catch {}
}

/** Сколько баллов можно списать к сумме товаров: не больше баланса и доли программы (до 50 %). */
export const maxPointsFor = (itemsRub: number, available: number) =>
  Math.max(0, Math.min(available, Math.floor((itemsRub * PROGRAM.maxRedeemPercent) / 100)));

/** Применён промокод, с которым баллами платить нельзя (правило бренда 15.12.2026). */
export const promoBlocksPoints = () => {
  const r = promoResult.value;
  return !!promoCode.value && !!r?.ok && !r.combineWithBonuses;
};
