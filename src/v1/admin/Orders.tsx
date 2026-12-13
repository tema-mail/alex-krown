import { useEffect, useState } from 'preact/hooks';
import { humanError, zayavki, type OrderCrm, type ShopOrder } from './save';
import Leads from './Leads';
import Sales from './Sales';
import { isPaid } from './orders-model';

/* «Заявки» и «Продажи» админки: настоящие заказы боевого сайта (владелец 08.12.2026: «делай, чтобы заявки
   туда и шли»). Сервер отдаёт их по адресу /ak-save/zayavki и обновляет раз в минуту, страница – тоже.
   С 11.12.2026 – как у EV SIBIR: карточку заявки можно перетащить в другой этап и открыть, статус продажи
   и «Доставлен» ставятся в карточке; правки хранит служба ak-save (поле crm заказа, ak_crm.py).
   Заявки – доска (Leads.tsx), продажи – оплаченные заказы (Sales.tsx), карточка – OrderCard.tsx. */
const ADMIN_URL = 'https://admin.alex-krown.com/orders/';

export default function Orders({ mode }: { mode: 'sales' | 'leads' }) {
  const [list, setList] = useState<ShopOrder[] | null>(null);
  const [at, setAt] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(true);

  /* заявки и заказы приходят с сервера сами: сервер пересобирает их раз в минуту, страница – тоже */
  const load = async () => {
    setBusy(true);
    try {
      const r = await zayavki();
      /* ответ мог уйти до свежей правки с доски или из карточки – более новую запись не затираем */
      setList((prev) => r.orders.map((o) => {
        const mine = prev?.find((x) => x.num === o.num)?.crm;
        return mine?.at && (!o.crm?.at || mine.at > o.crm.at) ? { ...o, crm: mine } : o;
      }));
      setAt(r.at);
      setErr('');
    } catch (e: any) {
      setErr(humanError(e));
    }
    setBusy(false);
  };
  useEffect(() => {
    load();
    const t = setInterval(load, 60000);
    return () => clearInterval(t);
  }, []);

  /* правка из карточки или с доски – сразу в список, не дожидаясь минутного обновления */
  const patch = (num: string, crm: OrderCrm) => setList((l) => (l ?? []).map((o) => (o.num === num ? { ...o, crm } : o)));
  /* тестовые заказы (отметка в карточке) в списки и выручку не идут; кнопка «Показать тестовые» – чтобы снять отметку */
  const [showTests, setShowTests] = useState(false);
  const tests = (list ?? []).filter((o) => o.crm?.test).length;
  const orders = (list ?? []).filter((o) => showTests || !o.crm?.test);
  const paid = orders.filter(isPaid).length;
  const when = at ? new Date(at).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';

  return (
    <div>
      <p class={`sync sync--${err ? 'off' : 'on'}`}>
        <span class="sync__dot" />
        {err
          ? `Не удалось получить заявки: ${err}`
          : list === null
            ? 'Получаем заявки с сервера…'
            : mode === 'sales'
              ? `Оплаченных заказов: ${paid}. Заказы без оплаты – в «Заявках». Обновлено ${when}.`
              : `Заявок: ${orders.length}, из них оплачено ${paid}. Карточку можно перетащить в другой этап или открыть. Обновлено ${when}.`}
        <span style="margin-left:auto;display:flex;gap:8px">
          {tests > 0 && <button class="btn ghost" onClick={() => setShowTests((v) => !v)}>{showTests ? 'Скрыть тестовые' : `Тестовые скрыты: ${tests}`}</button>}
          <button class="btn" disabled={busy} onClick={() => void load()}>{busy ? 'Обновляем…' : 'Обновить'}</button>
          <a class="btn" href={ADMIN_URL} target="_blank" rel="noopener">Оплаты и возвраты</a>
        </span>
      </p>
      {mode === 'sales' ? <Sales orders={orders} onSaved={patch} /> : <Leads orders={orders} onSaved={patch} onReload={() => void load()} />}
    </div>
  );
}
