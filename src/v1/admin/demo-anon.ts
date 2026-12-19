/* Обезличивание копии с боя для прототипа (19.12.2026): прототип лежит в публичном репозитории Pages, поэтому даже
   под замком в нём нет настоящих имён, телефонов, почт, адресов и комментариев покупателей. Суммы, товары, даты,
   статусы и города – настоящие. Один человек – одно имя «Покупатель N» во всех разделах (ключ – телефон, почта
   или номер клиента), чтобы заявки, заказы и карточки клиентов сходились между собой. */
const PHONE = /(\+7|\b8)[\s(-]*\d{3}[\s)-]*\d{3}[\s-]*\d{2}[\s-]*\d{2}\b/g;
const EMAIL = /[\w.+-]+@[\w-]+(\.[\w-]+)+/g;
const PERSON_KEYS = new Set(['customer', 'buyer', 'recipient', 'contact', 'contacts', 'client']);

export function anonymizer() {
  const ids = new Map<string, number>();
  const who = (phone: unknown, email: unknown, cid: unknown, id: unknown) => {
    const p = String(phone ?? '').replace(/\D/g, '').slice(-10);
    const key = p.length === 10 ? 'p' + p : email ? 'e' + String(email).toLowerCase() : cid ? 'c' + cid : 'i' + String(id ?? ids.size);
    if (!ids.has(key)) ids.set(key, ids.size + 1);
    return ids.get(key)!;
  };
  const text = (s: string) => s.replace(EMAIL, 'почта скрыта').replace(PHONE, 'телефон скрыт');
  const walk = (x: any, parent = ''): any => {
    if (Array.isArray(x)) return x.map((v) => walk(v, parent));
    if (!x || typeof x !== 'object') return typeof x === 'string' ? text(x) : x;
    const person = 'email' in x || 'phone' in x || PERSON_KEYS.has(parent);
    const n = person ? who(x.phone, x.email, x.customerId, x.id) : 0;
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(x)) {
      if (person && /^(name|fullName|firstName|lastName|customerName|fio)$/.test(k) && typeof v === 'string') out[k] = v ? `Покупатель ${n}` : v;
      else if (k === 'phone' && typeof v === 'string') out[k] = v ? `тел. скрыт ${String(n).padStart(2, '0')}` : v;
      else if (k === 'email' && typeof v === 'string') out[k] = v ? `pokupatel-${n}@primer.ru` : v;
      else if ((k === 'address' || k === 'comment' || k === 'note') && typeof v === 'string' && v) out[k] = k === 'address' ? 'адрес скрыт в прототипе' : 'текст скрыт в прототипе';
      else out[k] = walk(v, k);
    }
    return out;
  };
  return walk;
}
