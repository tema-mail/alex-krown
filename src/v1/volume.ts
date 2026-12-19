/* Скидка за сумму заказа (Артём 19.12.2026: «товаров от 100 000 ₽ – 7 %, от 200 000 ₽ – 10 %»). Пороги – во вкладке
   «Бонусы» админки (src/data/v1/loyalty.json → настройки сервера магазина orders.volumeDiscounts). Заказ считает сервер
   (shop-modules quote.ts: от суммы товаров по ценам каталога, до промокода и баллов, на доставку не действует); здесь –
   то же правило для показа в корзине и оформлении, в копейках с округлением вниз, как на сервере. Без импортов – чтобы
   правило проверял node-тест (scripts/volume.test.mjs). */

export interface VolumeStep {
  fromRub: number;
  percent: number;
}

const kop = (rub: number) => Math.round(rub * 100);

/** Пороги из правил (PROGRAM) по возрастанию суммы; неверные строки отброшены (их не пропустит и вкладка «Бонусы»). */
export const stepsOf = (program: unknown): VolumeStep[] =>
  ((program as { volumeDiscounts?: VolumeStep[] }).volumeDiscounts ?? [])
    .filter((v) => v.fromRub > 0 && v.percent > 0 && v.percent <= 100)
    .sort((a, b) => a.fromRub - b.fromRub);

/** Самый высокий порог, до которого дотянула сумма товаров; null – ни до одного. */
export function volumeStepFor(itemsRub: number, steps: VolumeStep[]): VolumeStep | null {
  let best: VolumeStep | null = null;
  for (const s of steps) if (kop(itemsRub) >= kop(s.fromRub)) best = s;
  return best;
}

/** Скидка в рублях к сумме товаров по ценам каталога (как percentOf на сервере: копейки вниз). */
export function volumeDiscountFor(itemsRub: number, steps: VolumeStep[]): number {
  const s = volumeStepFor(itemsRub, steps);
  return s ? Math.floor((kop(itemsRub) * Math.round(s.percent * 100)) / 10_000) / 100 : 0;
}

/** Следующий порог и сколько до него добрать; null – порогов нет или взят самый высокий. */
export function nextVolumeStep(itemsRub: number, steps: VolumeStep[]): { step: VolumeStep; leftRub: number } | null {
  const s = steps.find((x) => kop(itemsRub) < kop(x.fromRub));
  return s ? { step: s, leftRub: (kop(s.fromRub) - kop(itemsRub)) / 100 } : null;
}

/** Скидка, процент и следующий порог для суммы товаров. */
export function volumeOf(itemsRub: number, steps: VolumeStep[]): { percent: number; rub: number; next: { step: VolumeStep; leftRub: number } | null } {
  return { percent: volumeStepFor(itemsRub, steps)?.percent ?? 0, rub: volumeDiscountFor(itemsRub, steps), next: nextVolumeStep(itemsRub, steps) };
}

export const pct = (n: number) => `${n.toLocaleString('ru-RU')}%`;
