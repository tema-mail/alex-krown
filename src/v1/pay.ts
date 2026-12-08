/* Оплата картой (ЮKassa) – напрямую к API магазина, без движка кабинета.
   Почему не через движок (владелец 08.12.2026: «при заявке юкасса не открывается»): на боевом
   alex-krown.com кабинет скрыт (PUBLIC_HIDE_LK), и к API магазина проброшены только /api/guest-orders,
   /api/orders/* и /api/payments/*. Движок кабинета при открытии читает /api/account – на бою этот адрес
   отдаёт статика (404), движок падает, и способ «Картой онлайн» не показывался вовсе, хотя сервер
   магазина готов: payments.available() = {"card":true}, ключи ЮKassa приняты.
   Эти три запроса ходят по проброшенным адресам и работают и гостю (cookie __Host-gsid, её ставит
   /api/guest-orders), и вошедшему покупателю на стенде. */

/** Ошибка магазина: status – код ответа (0 – связь не состоялась), message – текст покупателю. */
export class PayError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'PayError';
  }
}

async function req<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  let r: Response;
  try {
    r = await fetch(path, {
      method,
      credentials: 'same-origin',
      ...(body === undefined ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
    });
  } catch {
    throw new PayError(0, 'Нет связи с магазином – проверьте интернет');
  }
  const data = (await r.json().catch(() => null)) as { message?: unknown } | null;
  if (!r.ok) {
    const msg = r.status < 500 && typeof data?.message === 'string' && data.message ? data.message : 'Магазин не ответил – попробуйте позже';
    throw new PayError(r.status, msg);
  }
  return data as T;
}

/** Подключена ли оплата картой на сервере магазина. Адреса нет (404) – значит не подключена. */
export async function cardAvailable(): Promise<boolean> {
  try {
    const r = await req<{ card?: unknown }>('GET', '/api/payments/available');
    return r.card === true;
  } catch (e) {
    if (e instanceof PayError && e.status === 404) return false;
    throw e;
  }
}

/** Начать оплату заказа: адрес страницы ЮKassa, куда уходит покупатель. */
export async function startPayment(orderId: string): Promise<string> {
  const r = await req<{ confirmationUrl?: unknown }>('POST', `/api/orders/${encodeURIComponent(orderId)}/payment/start`, {});
  const url = r.confirmationUrl;
  if (typeof url !== 'string' || !url.startsWith('https://')) throw new PayError(200, 'Магазин ответил непонятно – попробуйте позже');
  return url;
}

/** Состояние оплаты заказа для страницы возврата из банка. */
export async function paymentStatus(orderId: string): Promise<{ state: 'paid' | 'pending' | 'declined' | 'none'; message: string }> {
  const r = await req<{ state?: unknown; message?: unknown }>('GET', `/api/orders/${encodeURIComponent(orderId)}/payment`);
  const s = r.state;
  return {
    state: s === 'paid' || s === 'pending' || s === 'declined' ? s : 'none',
    message: typeof r.message === 'string' ? r.message : '',
  };
}
