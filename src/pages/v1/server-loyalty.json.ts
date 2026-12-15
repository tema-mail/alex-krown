/** Правила бонусной программы для сервера магазина: три настройки (статусы, баллы, заказы) – ровно то, что принимает
    `shop-cli.ts settings set`. Забирает файл служба `ak-catalog-sync` на сервере (docs/server/ak-catalog-sync.sh) и
    отдаёт боевому API, когда файл изменился: правка статусов во вкладке «Бонусы» доходит до начисления за минуту. */
import type { APIRoute } from 'astro';
import program from '../../data/v1/loyalty.json';
import { serverSettings } from '../../v1/loyalty-server';

/** Правила, исправленные мимо админки и неверные (админка такие не сохранит), не роняют сборку сайта: файл пустой,
    служба на сервере его не примет и запишет ошибку в журнал, а цены и товары выложатся как обычно. */
export const GET: APIRoute = () => {
  let body = {};
  try {
    body = serverSettings(program);
  } catch (e) {
    console.warn(`server-loyalty.json: правила не переведены – ${(e as Error).message}`);
  }
  return new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
};
