import { useEffect, useState } from 'preact/hooks';
import { canSave, humanError, promoDelete, promoList, promoSave, type PromoInput, type PromoView } from './save';
import { SALE_GROUP } from '../promo-groups';

/* Админка → «Бонусы» → «Промокоды» (владелец 15.12.2026: «создавать и назначать параметры как в Тильде, применять на
   товары»). Промокоды живут в базе магазина: репозиторий сайта публичный, коды в нём увидел бы любой. Сохранение – сразу
   в магазин через ak-save (без пересборки сайта), скидку в корзине и в заказе считает сервер магазина. Здесь – только
   форма и понятные проверки; окончательную проверку делает магазин и отвечает текстом. */

export interface PromoSection { path: string; label: string }
export interface PromoProduct { uid: string; title: string }

/** Сроки – по Москве: «с» – с начала дня, «по» – до конца дня включительно. */
const MSK = '+03:00';
const CODE_RE = /^[A-Z0-9_-]{3,32}$/;

interface Draft {
  id: string | null; code: string; title: string; kind: 'percent' | 'amount'; value: string; target: 'items' | 'delivery';
  minSubtotal: string; startDate: string; endDate: string; usageLimit: string; perCustomerLimit: string;
  scopeKind: 'all' | 'groups' | 'products'; groups: string[]; ids: string[]; noSale: boolean;
  combineWithBonuses: boolean; releaseOnCancel: boolean; note: string; active: boolean;
}
const EMPTY: Draft = {
  id: null, code: '', title: '', kind: 'percent', value: '', target: 'items', minSubtotal: '', startDate: '', endDate: '',
  usageLimit: '', perCustomerLimit: '', scopeKind: 'all', groups: [], ids: [], noSale: false,
  combineWithBonuses: true, releaseOnCancel: true, note: '', active: true,
};
const day = (iso?: string) => (iso ? iso.slice(0, 10) : '');
const toDraft = (p: PromoView): Draft => ({
  id: p.id, code: p.code, title: p.title, kind: p.discount.kind,
  value: String(p.discount.kind === 'percent' ? p.discount.percent : p.discount.rub), target: p.target,
  minSubtotal: p.minSubtotalRub ? String(p.minSubtotalRub) : '', startDate: day(p.startsAt), endDate: day(p.endsAt),
  usageLimit: p.usageLimit ? String(p.usageLimit) : '', perCustomerLimit: p.perCustomerLimit ? String(p.perCustomerLimit) : '',
  scopeKind: p.scope.kind, groups: p.scope.kind === 'groups' ? p.scope.groups : [], ids: p.scope.kind === 'products' ? p.scope.ids : [],
  noSale: p.excludeGroups.includes(SALE_GROUP), combineWithBonuses: p.combineWithBonuses, releaseOnCancel: p.releaseOnCancel, note: p.note, active: p.active,
});
const num = (v: string) => (v.trim() === '' ? NaN : Number(v.replace(',', '.').replace(/\s/g, '')));
const limitOf = (v: string) => (v.trim() === '' ? null : num(v));

/** Черновик → параметры для магазина и ошибки словами (пусто – можно сохранять). */
export function toInput(d: Draft): { input: PromoInput; errors: string[] } {
  const errors: string[] = [];
  const code = d.code.replace(/\s+/g, '').toUpperCase();
  if (!CODE_RE.test(code)) errors.push('Код – латиница, цифры, «-» и «_», от 3 до 32 знаков');
  const value = num(d.value);
  if (d.kind === 'percent' && !(value >= 0.01 && value <= 100)) errors.push('Скидка в процентах – от 0,01 до 100');
  if (d.kind === 'amount' && !(Number.isInteger(value) && value >= 1)) errors.push('Скидка в рублях – целое число от 1');
  const min = d.minSubtotal.trim() === '' ? 0 : num(d.minSubtotal);
  if (!(Number.isInteger(min) && min >= 0)) errors.push('Минимальная сумма заказа – целое число рублей');
  const usageLimit = limitOf(d.usageLimit);
  if (usageLimit !== null && !(Number.isInteger(usageLimit) && usageLimit >= 1)) errors.push('Сколько раз всего – целое число от 1 или пусто');
  if (d.startDate && d.endDate && d.startDate > d.endDate) errors.push('Начало акции позже конца');
  if (d.scopeKind === 'groups' && !d.groups.length) errors.push('Выберите хотя бы один раздел');
  if (d.scopeKind === 'products' && !d.ids.length) errors.push('Выберите хотя бы один товар');
  const scope: PromoInput['scope'] = d.scopeKind === 'groups' ? { kind: 'groups', groups: d.groups } : d.scopeKind === 'products' ? { kind: 'products', ids: d.ids } : { kind: 'all' };
  const input: PromoInput = {
    code, title: d.title.trim(),
    discount: d.kind === 'percent' ? { kind: 'percent', percent: value } : { kind: 'amount', rub: value },
    target: d.target,
    ...(d.startDate ? { startsAt: `${d.startDate}T00:00:00${MSK}` } : {}),
    ...(d.endDate ? { endsAt: `${d.endDate}T23:59:59${MSK}` } : {}),
    // правила бренда (владелец 15.12.2026): один раз на покупателя и без оплаты баллами – у любого кода; служба
    // ak-save ставит их и сама (PROMO_RULES), форма их не меняет
    usageLimit, perCustomerLimit: 1, minSubtotalRub: min,
    combineWithBonuses: false, releaseOnCancel: d.releaseOnCancel,
    // на доставку область и «без товаров со скидкой» не действуют – не сохраняем, чтобы не путать
    scope: d.target === 'items' ? scope : { kind: 'all' },
    excludeGroups: d.target === 'items' && d.noSale ? [SALE_GROUP] : [],
    note: d.note.trim(), active: d.active,
  };
  return { input, errors };
}

/** Параметры промокода из списка – ровно поля, которые принимает магазин (лишние он отвергнет). */
const inputOf = (p: PromoView): PromoInput => toInput(toDraft(p)).input;

const rubText = (n: number) => n.toLocaleString('ru-RU') + ' ₽';
const discountText = (p: PromoView) => (p.discount.kind === 'percent' ? `${String(p.discount.percent).replace('.', ',')} %` : rubText(p.discount.rub));
const fmtDay = (iso?: string) => (iso ? iso.slice(0, 10).split('-').reverse().join('.') : '');
function termText(p: PromoView): string {
  if (p.startsAt && p.endsAt) return `${fmtDay(p.startsAt)} – ${fmtDay(p.endsAt)}`;
  if (p.startsAt) return `с ${fmtDay(p.startsAt)}`;
  if (p.endsAt) return `по ${fmtDay(p.endsAt)}`;
  return 'без срока';
}
/** Действует ли сейчас: выключен, ещё не начался, закончился, исчерпан. */
function stateOf(p: PromoView, now = Date.now()): { text: string; cls: string } {
  if (!p.active) return { text: 'Выключен', cls: 'tag' };
  if (p.startsAt && Date.parse(p.startsAt) > now) return { text: 'Ещё не начался', cls: 'tag' };
  if (p.endsAt && Date.parse(p.endsAt) < now) return { text: 'Закончился', cls: 'tag tag--bad' };
  if (p.usageLimit !== null && p.used + p.reserved >= p.usageLimit) return { text: 'Исчерпан', cls: 'tag tag--bad' };
  return { text: 'Действует', cls: 'tag tag--paid' };
}

export default function PromoAdmin({ sections, products }: { sections: PromoSection[]; products: PromoProduct[] }) {
  const [list, setList] = useState<PromoView[] | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [find, setFind] = useState('');
  const connected = canSave();

  const load = async () => {
    try {
      setList(await promoList());
    } catch (e) {
      setMsg({ kind: 'error', text: `Промокоды не загрузились: ${humanError(e)}` });
    }
  };
  useEffect(() => {
    if (connected) void load();
  }, []);

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      setMsg({ kind: 'ok', text: ok });
      await load();
      return true;
    } catch (e) {
      setMsg({ kind: 'error', text: humanError(e) });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const checked = draft ? toInput(draft) : null;
  const set = (patch: Partial<Draft>) => draft && setDraft({ ...draft, ...patch });
  const val = (e: Event) => (e.target as HTMLInputElement).value;
  const toggle = (arr: string[], v: string) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);
  const titleOf = new Map(products.map((p) => [p.uid, p.title]));
  const labelOf = new Map(sections.map((s) => [s.path, s.label]));
  const found = find.trim().length < 2 ? [] : products.filter((p) => p.title.toLowerCase().includes(find.trim().toLowerCase())).slice(0, 30);

  const save = async () => {
    if (!draft || !checked || checked.errors.length) return;
    const ok = await run(() => promoSave(draft.id, checked.input), draft.id ? `Промокод ${checked.input.code} сохранён` : `Промокод ${checked.input.code} создан – уже действует в корзине`);
    if (ok) setDraft(null);
  };

  return (
    <div class="panel">
      <div class="tools" style="margin:0 0 10px">
        <h2 style="margin:0">Промокоды</h2>
        {connected && !draft && <button class="btn primary" onClick={() => (setDraft({ ...EMPTY }), setMsg(null))}>+ Новый промокод</button>}
      </div>
      <p class="muted" style="margin:-4px 0 12px">Покупатель вводит код в корзине – скидку считает магазин, она видна в заказе, в оплате и чеке, в заявке и в уведомлении. Сохраняется сразу, без пересборки сайта.</p>
      {!connected && <p class="demo-note">Промокоды видны и правятся только после входа в админку на alex-krown.com.</p>}
      {msg && <div class="demo-note" role={msg.kind === 'error' ? 'alert' : 'status'} style={msg.kind === 'error' ? 'border-color:#e6b4b4;background:#fdf2f2;color:#8c1c2c' : ''}>{msg.text}</div>}

      {draft && checked && (
        <div class="panel" style="background:#fafbfa">
          <h2>{draft.id ? `Промокод ${draft.code}` : 'Новый промокод'}</h2>
          <div class="fgrid">
            <label class="f"><span>Код <em>латиница и цифры, регистр не важен</em></span><input value={draft.code} maxLength={32} onInput={(e) => set({ code: val(e) })} placeholder="WINTER20" /></label>
            <label class="f"><span>Название <em>для себя</em></span><input value={draft.title} maxLength={120} onInput={(e) => set({ title: val(e) })} placeholder="Зимняя распродажа" /></label>
            <label class="f"><span>Скидка</span>
              <span style="display:flex;gap:8px">
                <input inputMode="decimal" value={draft.value} onInput={(e) => set({ value: val(e) })} placeholder={draft.kind === 'percent' ? '10' : '500'} />
                <select value={draft.kind} onChange={(e) => set({ kind: val(e) as Draft['kind'] })} style="width:90px"><option value="percent">%</option><option value="amount">₽</option></select>
              </span>
            </label>
            <label class="f"><span>На что</span>
              <select value={draft.target} onChange={(e) => set({ target: val(e) as Draft['target'] })}><option value="items">На товары</option><option value="delivery">На доставку</option></select>
            </label>
            <label class="f"><span>Минимальная сумма заказа, ₽ <em>пусто – любая</em></span><input inputMode="numeric" value={draft.minSubtotal} onInput={(e) => set({ minSubtotal: val(e) })} /></label>
            <label class="f"><span>Сколько раз всего <em>пусто – без ограничения</em></span><input inputMode="numeric" value={draft.usageLimit} onInput={(e) => set({ usageLimit: val(e) })} /></label>
            <label class="f"><span>Действует с <em>по Москве</em></span><input type="date" value={draft.startDate} onInput={(e) => set({ startDate: val(e) })} /></label>
            <label class="f"><span>Действует по <em>включительно</em></span><input type="date" value={draft.endDate} onInput={(e) => set({ endDate: val(e) })} /></label>
          </div>

          {draft.target === 'items' && (
            <div style="margin-top:14px">
              <div class="f"><span>На какие товары</span></div>
              <div style="display:flex;gap:16px;flex-wrap:wrap;margin:6px 0 10px">
                {([['all', 'Все товары'], ['groups', 'Разделы каталога'], ['products', 'Выбранные товары']] as const).map(([k, t]) => (
                  <label><input type="radio" name="promo-scope" checked={draft.scopeKind === k} onChange={() => set({ scopeKind: k })} /> {t}</label>
                ))}
              </div>
              {draft.scopeKind === 'groups' && (
                <div style="display:flex;flex-wrap:wrap;gap:4px 14px;max-height:220px;overflow:auto">
                  {sections.map((s) => <label><input type="checkbox" checked={draft.groups.includes(s.path)} onChange={() => set({ groups: toggle(draft.groups, s.path) })} /> {s.label}</label>)}
                </div>
              )}
              {draft.scopeKind === 'products' && (
                <div>
                  <div>{draft.ids.map((id) => <span class="chip">{titleOf.get(id) ?? id} <button class="btn ghost" style="height:18px;padding:0 4px" title="Убрать" onClick={() => set({ ids: draft.ids.filter((x) => x !== id) })}>×</button></span>)}</div>
                  <label class="f" style="margin-top:6px"><input value={find} onInput={(e) => setFind(val(e))} placeholder="Найти товар по названию" /></label>
                  {found.map((p) => <div><label><input type="checkbox" checked={draft.ids.includes(p.uid)} onChange={() => set({ ids: toggle(draft.ids, p.uid) })} /> {p.title}</label></div>)}
                </div>
              )}
              <label style="display:block;margin-top:10px"><input type="checkbox" checked={draft.noSale} onChange={() => set({ noSale: !draft.noSale })} /> Не действует на товары со скидкой (с зачёркнутой ценой)</label>
            </div>
          )}
          <div style="margin-top:10px;display:grid;gap:6px">
            <label><input type="checkbox" checked={draft.releaseOnCancel} onChange={() => set({ releaseOnCancel: !draft.releaseOnCancel })} /> Если заказ отменён – промокод можно использовать снова</label>
            <label><input type="checkbox" checked={draft.active} onChange={() => set({ active: !draft.active })} /> Включён</label>
          </div>
          <div class="muted small" style="margin-top:10px;line-height:1.5">
            Для всех промокодов: в заказе – один промокод; один покупатель – один раз (считаем по аккаунту и по телефону: ни новым номером, ни без входа код не повторить);
            вместе с оплатой баллами нельзя; на товары со скидкой действует, если не отмечено «не действует» выше;
            баллы за покупку начисляются с суммы после скидки.
          </div>
          <label class="f" style="margin-top:10px"><span>Заметка <em>видна только в админке</em></span><textarea rows={2} maxLength={500} value={draft.note} onInput={(e) => set({ note: val(e) })} /></label>
          {checked.errors.length > 0 && <div class="demo-note" role="alert" style="border-color:#e6b4b4;background:#fdf2f2;color:#8c1c2c;display:block;margin-top:10px">{checked.errors.map((x) => <div>{x}</div>)}</div>}
          <div class="tools" style="margin:12px 0 0">
            <button class="btn" disabled={busy} onClick={() => setDraft(null)}>Отмена</button>
            <button class="btn primary" disabled={busy || checked.errors.length > 0} onClick={save}>{busy ? 'Сохраняем…' : 'Сохранить'}</button>
          </div>
        </div>
      )}

      {connected && list === null && !msg && <p class="muted">Загружаем промокоды…</p>}
      {list && list.length === 0 && <p class="muted">Промокодов пока нет.</p>}
      {list && list.length > 0 && (
        <div style="overflow-x:auto">
          <table class="vt vt--cols">
            <thead><tr><th>Код</th><th>Скидка</th><th>На что</th><th>Срок</th><th>Использован</th><th>Статус</th><th></th></tr></thead>
            <tbody>
              {list.map((p) => {
                const st = stateOf(p);
                const scope = p.target === 'delivery' ? 'Доставка' : p.scope.kind === 'all' ? 'Все товары' : p.scope.kind === 'groups' ? p.scope.groups.map((g) => labelOf.get(g) ?? g).join(', ') : `Товары: ${p.scope.ids.length}`;
                return (
                  <tr>
                    <td><code>{p.code}</code>{p.title && <div class="muted small">{p.title}</div>}</td>
                    <td>{discountText(p)}{p.minSubtotalRub > 0 && <div class="muted small">от {rubText(p.minSubtotalRub)}</div>}</td>
                    <td>{scope}{p.excludeGroups.includes(SALE_GROUP) && <div class="muted small">кроме товаров со скидкой</div>}</td>
                    <td>{termText(p)}</td>
                    <td>{p.used}{p.usageLimit !== null ? ` из ${p.usageLimit}` : ''}{p.reserved > 0 && <div class="muted small">ждут оплаты: {p.reserved}</div>}{p.discountTotalRub > 0 && <div class="muted small">скидок на {rubText(p.discountTotalRub)}</div>}</td>
                    <td><span class={st.cls}>{st.text}</span></td>
                    <td style="white-space:nowrap">
                      <button class="btn ghost" disabled={busy} onClick={() => (setDraft(toDraft(p)), setMsg(null))}>Изменить</button>
                      <button class="btn ghost" disabled={busy} onClick={() => void run(() => promoSave(p.id, { ...inputOf(p), active: !p.active }), p.active ? `Промокод ${p.code} выключен` : `Промокод ${p.code} включён`)}>{p.active ? 'Выключить' : 'Включить'}</button>
                      {p.used + p.reserved === 0 && <button class="btn ghost" disabled={busy} onClick={() => confirm(`Удалить промокод ${p.code}?`) && void run(() => promoDelete(p.id), `Промокод ${p.code} удалён`)}>Удалить</button>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
