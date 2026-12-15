import { useState } from 'preact/hooks';
import { fmt } from '../store';
import { applyPromo, dropPromo, PROMO_ON, promoBusy, promoCode, promoExtra, promoResult } from '../promo';

/* Поле промокода (владелец 15.12.2026) – в корзине и в оформлении. Код запоминается между страницами (promo.ts),
   скидку считает сервер магазина. Телефон и цену доставки оформление кладёт в promoExtra (promo.ts). */
export default function PromoField() {
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  if (!PROMO_ON) return null;
  const code = promoCode.value;
  const r = promoResult.value;
  const busy = promoBusy.value;
  /* цена доставки из оформления: нет – корзина или пункт не выбран, 0 – самовывоз или доставка уже бесплатная */
  const deliveryRub = promoExtra.value.deliveryRub;

  if (code) {
    return (
      <div class="promo" aria-live="polite">
        <p class="promo__on">
          <span>
            Промокод <b>{code}</b>
            {r?.ok ? (r.target === 'delivery' ? (r.discountRub > 0 ? <>: доставка −{fmt(r.discountRub)}</> : ': скидка на доставку') : <>: −{fmt(r.discountRub)}</>) : ''}
          </span>
          <button type="button" class="promo__drop" onClick={() => (dropPromo(), setError(''))}>Убрать</button>
        </p>
        {r && !r.ok && <p class="field__err" role="alert">{r.message}</p>}
        {r?.ok && r.target === 'delivery' && r.discountRub === 0 && (
          <p class="pp__hint">{deliveryRub === 0 ? 'Доставка и так бесплатная – промокоду скидывать нечего.' : 'Скидка на доставку появится в оформлении, когда выберете пункт выдачи СДЭК.'}</p>
        )}
        {r?.ok && !r.combineWithBonuses && <p class="pp__hint">С этим промокодом баллами не оплатить.</p>}
      </div>
    );
  }

  const submit = async (e: Event) => {
    e.preventDefault();
    e.stopPropagation(); // поле стоит внутри формы оформления – Enter не должен отправлять заказ
    const raw = text.trim();
    if (!raw) return setError('Введите промокод');
    setError('');
    const res = await applyPromo(raw);
    if (res.ok) setText('');
    else setError(res.message);
  };

  return (
    <div class="promo">
      <div class="promo__row">
        <label class="field">
          Промокод
          <input
            value={text}
            onInput={(e) => setText((e.target as HTMLInputElement).value)}
            onKeyDown={(e) => e.key === 'Enter' && submit(e)}
            autocomplete="off"
            autocapitalize="characters"
            spellcheck={false}
            maxLength={64}
          />
        </label>
        <button type="button" class="btn" disabled={busy} onClick={submit}>{busy ? 'Проверяем…' : 'Применить'}</button>
      </div>
      {error && <p class="field__err" role="alert">{error}</p>}
    </div>
  );
}
