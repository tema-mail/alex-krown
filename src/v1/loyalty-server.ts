/** Правила бонусной программы для сервера магазина (shop-modules `shop-cli.ts settings set tiers|bonus|orders`) из
    src/data/v1/loyalty.json – того, что владелец правит во вкладке «Бонусы» админки сайта.
    Владелец 15.12.2026: «в бонусах настройку системы лояльности: как называются статусы, процент начисления и порог
    перехода». Вкладка правила уже меняла, но на бой они до сервера не доходили – начисление шло по старым.
    Перевод тот же, что у выкладки стенда (shop-modules deploy/alexkrown/deploy.sh, шаг 5): % → сотые доли ×100,
    ₽ → копейки ×100, балл = 100 копеек; первый статус – базовый процент заказа (baseCashbackBp). */
export interface Program {
  signupBonus: number;
  maxRedeemPercent: number;
  levels: { id: string; title: string; fromRub: number; percent: number }[];
  paymentDays: number;
  returnDays: number;
}

const bp = (percent: number) => String(Math.round(percent * 100));
const kop = (rub: number) => String(Math.round(rub * 100));

export function serverSettings(p: Program) {
  if (!p.levels.length) throw new Error('нет статусов');
  if (!(p.paymentDays >= 1 && p.paymentDays <= 7)) throw new Error('paymentDays вне 1–7');
  return {
    tiers: { levels: p.levels.map((l) => ({ id: l.id, title: l.title, minSpend: kop(l.fromRub), cashbackBp: bp(l.percent) })), period: { kind: 'all' } },
    bonus: { pointValue: '100', maxRedeemBp: bp(p.maxRedeemPercent), expireAfterDays: null, signupBonus: String(p.signupBonus), subscribeBonus: '0' },
    orders: { paymentMinutes: p.paymentDays * 1440, returnDays: p.returnDays, baseCashbackBp: bp(p.levels[0].percent), paymentConfirmation: 'shop' },
  };
}
