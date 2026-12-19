import { useEffect, useState } from 'preact/hooks';
import { LOYALTY_PATH, buildOf, canSave, commit, humanError, readJson } from './save';
/** Режим сборки: бой – кабинет выключен (PUBLIC_HIDE_LK=1), стенд – кабинет на сервере, Pages – демо в браузере. */
const HIDE_LK = import.meta.env.PUBLIC_HIDE_LK === '1';
const API_MODE = import.meta.env.PUBLIC_LOYALTY === 'api';

/* Админка → «Бонусы»: правила программы лояльности (src/data/v1/loyalty.json) – поля и подписи как на экране настроек
   демо-стенда shop-modules (apps/demo/src/components/Settings.tsx: «Статусы», «Бонусы», «Заказы»). Проверки – те же,
   что делает движок (modules/tiers/rules.ts checkTiersConfig, apps/demo/src/engine/shop.ts checkShopSettings): неверное
   значение не сохраняется, иначе кабинет у покупателей не откроется. Сохранение – коммитом, как у товаров. */

export interface Level { id: string; title: string; fromRub: number; percent: number }
/** Скидка за сумму заказа (Артём 19.12.2026): от суммы товаров до промокода и баллов, на доставку не действует. */
export interface VolumeStep { fromRub: number; percent: number }
export interface Program { signupBonus: number; maxRedeemPercent: number; levels: Level[]; paymentDays: number; returnDays: number; autoAdvanceDays?: number; volumeDiscounts?: VolumeStep[] }
type Status = { kind: 'idle' | 'saving' | 'building' | 'done' | 'error'; text: string; sha?: string };
/** черновик формы – текст, как набран: «7,» не должен превращаться в 7 посреди набора (как Settings.tsx shop-modules) */
interface DraftLevel { id: string; title: string; fromRub: string; percent: string }
interface Draft { signupBonus: string; maxRedeemPercent: string; levels: DraftLevel[]; paymentDays: string; returnDays: string; autoAdvanceDays: string; volume: { fromRub: string; percent: string }[] }
const toDraft = (p: Program): Draft => ({
  signupBonus: String(p.signupBonus), maxRedeemPercent: String(p.maxRedeemPercent), paymentDays: String(p.paymentDays), returnDays: String(p.returnDays), autoAdvanceDays: String(p.autoAdvanceDays ?? 0),
  levels: p.levels.map((l) => ({ id: l.id, title: l.title, fromRub: String(l.fromRub), percent: String(l.percent) })),
  volume: (p.volumeDiscounts ?? []).map((v) => ({ fromRub: String(v.fromRub), percent: String(v.percent) })),
});

const num = (v: string) => (v.trim() === '' ? NaN : Number(v.replace(',', '.').replace(/\s/g, '')));
const pctOk = (x: number) => Number.isFinite(x) && x >= 0 && x <= 100;
const toProgram = (d: Draft): Program => ({
  signupBonus: num(d.signupBonus), maxRedeemPercent: num(d.maxRedeemPercent), paymentDays: num(d.paymentDays), returnDays: num(d.returnDays), autoAdvanceDays: num(d.autoAdvanceDays),
  levels: d.levels.map((l) => ({ id: l.id, title: l.title.trim(), fromRub: num(l.fromRub), percent: num(l.percent) })),
  volumeDiscounts: d.volume.map((v) => ({ fromRub: num(v.fromRub), percent: num(v.percent) })),
});
/* движок сравнивает пороги в копейках после округления – так же и здесь, иначе 100 и 100,001 пройдут админку и сломают кабинет */
const kop = (rub: number) => Math.round(rub * 100);

/** то же, что проверяет движок, – словами для владельца */
export function problems(p: Program): string[] {
  const out: string[] = [];
  if (!pctOk(p.maxRedeemPercent)) out.push('Доля оплаты баллами – от 0 до 100%');
  if (!Number.isInteger(p.signupBonus) || p.signupBonus < 0) out.push('Баллы за регистрацию – целое число от 0');
  if (!p.levels.length) out.push('Нужен хотя бы один статус');
  if (p.levels[0] && kop(p.levels[0].fromRub) !== 0) out.push('Первый статус должен начинаться с 0 ₽');
  if (new Set(p.levels.map((l) => l.id)).size !== p.levels.length) out.push('Статусы повторяются – обновите страницу');
  p.levels.forEach((l, i) => {
    if (!l.title.trim()) out.push(`Статус ${i + 1}: нет названия`);
    if (!pctOk(l.percent)) out.push(`«${l.title || i + 1}»: процент вне 0–100%`);
    if (!Number.isFinite(l.fromRub) || l.fromRub < 0) out.push(`«${l.title || i + 1}»: неверный порог`);
    const prev = p.levels[i - 1];
    if (prev && !(kop(l.fromRub) > kop(prev.fromRub))) out.push(`«${l.title || i + 1}»: порог должен быть больше, чем у «${prev.title}»`);
  });
  if (!Number.isInteger(p.paymentDays) || p.paymentDays < 1 || p.paymentDays > 7) out.push('Срок оплаты – от 1 до 7 дней');
  if (!Number.isInteger(p.returnDays) || p.returnDays < 0 || p.returnDays > 365) out.push('Баллы после доставки – через 0–365 дней');
  const auto = p.autoAdvanceDays ?? 0;
  if (!Number.isInteger(auto) || auto < 0 || auto > 60) out.push('Этапы сами – через 0–60 дней (0 – выключено)');
  const vol = p.volumeDiscounts ?? [];
  if (vol.length > 5) out.push('Скидка за сумму – не больше 5 порогов');
  vol.forEach((v, i) => {
    if (!Number.isFinite(v.fromRub) || kop(v.fromRub) <= 0) out.push(`Скидка за сумму, строка ${i + 1}: сумма больше 0 ₽`);
    if (!Number.isFinite(v.percent) || Math.round(v.percent * 100) <= 0 || v.percent > 100) out.push(`Скидка за сумму, строка ${i + 1}: процент от 0 до 100%`);
  });
  if (new Set(vol.map((v) => kop(v.fromRub))).size !== vol.length) out.push('Скидка за сумму: суммы повторяются');
  return out;
}

export default function BonusAdmin({ initial }: { initial: Program }) {
  const [d, setD] = useState<Draft>(toDraft(initial));
  const [saved, setSaved] = useState<Program>(initial);
  const [connected, setConnected] = useState(false);
  const [status, setStatus] = useState<Status>({ kind: 'idle', text: '' });

  /* свежие правила прямо из репозитория: собранный сайт отстаёт на время сборки */
  const reload = async () => {
    const fresh = await readJson<Program>(LOYALTY_PATH);
    setD(toDraft(fresh));
    setSaved(fresh);
  };
  useEffect(() => {
    if (canSave()) {
      setConnected(true);
      reload().catch((e) => setStatus({ kind: 'error', text: `Не удалось загрузить свежие правила: ${humanError(e)}` }));
    }
  }, []);

  /* ждём, пока правила выложатся на сайт (как во вкладке «Товары») */
  useEffect(() => {
    if (status.kind !== 'building' || !status.sha) return;
    const sha = status.sha;
    let stop = false;
    const until = Date.now() + 15 * 60 * 1000;
    const tick = async () => {
      if (stop) return;
      try {
        const b = await buildOf(sha);
        if (b && b.status === 'completed') {
          setStatus(b.conclusion === 'success'
            ? { kind: 'done', text: 'Сайт обновлён – новые правила уже в кабинете и на сайте' }
            : { kind: 'error', text: 'Выложить на сайт не получилось – напишите разработчику' });
          return;
        }
      } catch {}
      if (Date.now() > until) {
        setStatus({ kind: 'error', text: 'Правка сохранена, но на сайте пока не видна – напишите разработчику' });
        return;
      }
      setTimeout(tick, 10000);
    };
    const t = setTimeout(tick, 15000);
    return () => ((stop = true), clearTimeout(t));
  }, [status.kind, status.sha]);

  const p = toProgram(d);
  const errs = problems(p);
  const changed = JSON.stringify(p) !== JSON.stringify(saved);
  const set = (patch: Partial<Draft>) => setD({ ...d, ...patch });
  const setVol = (i: number, patch: Partial<Draft['volume'][number]>) => set({ volume: d.volume.map((v, j) => (j === i ? { ...v, ...patch } : v)) });
  const setLevel = (i: number, patch: Partial<DraftLevel>) => set({ levels: d.levels.map((l, j) => (j === i ? { ...l, ...patch } : l)) });
  const val = (e: Event) => (e.target as HTMLInputElement).value;

  const save = async () => {
    if (errs.length) return;
    if (!connected) return setStatus({ kind: 'error', text: 'Войдите в админку заново, чтобы правила попали на сайт' });
    setStatus({ kind: 'saving', text: 'Сохраняем…' });
    try {
      const sha = await commit([{ path: LOYALTY_PATH, text: JSON.stringify(p, null, 2) + '\n' }], `Админка: правила бонусной программы – баллами до ${p.maxRedeemPercent}%, статусы ${p.levels.map((l) => `${l.title} ${l.percent}%`).join(' / ')}`);
      setSaved(p);
      setStatus({ kind: 'building', text: 'Сохранено. Сайт обновляется – обычно 1–2 минуты', sha });
    } catch (e: any) {
      setStatus({ kind: 'error', text: `Не сохранилось: ${humanError(e)}` });
    }
  };

  return (
    <div>
      <div class={`sync sync--${connected ? 'on' : 'off'}`}>
        <span class="sync__dot" />
        <span>{connected ? 'Изменения попадают на сайт' : 'Режим просмотра: изменения не сохраняются – войдите в админку заново'}</span>
        {status.kind !== 'idle' && <span class={`sync__st sync__st--${status.kind}`}>{status.text}</span>}
      </div>

      <div class="tools">
        <h1>Бонусная программа</h1>
        <button class="btn" disabled={!changed} onClick={() => setD(toDraft(saved))}>Отменить изменения</button>
        <button class="btn primary" disabled={!changed || errs.length > 0 || status.kind === 'saving'} onClick={save}>Сохранить</button>
      </div>
      <p class="demo-note">{HIDE_LK ? 'Кабинет покупателя на сайте сейчас выключен: покупатели не видят баллы и не могут ими платить. Правила вступят в силу, когда кабинет включим.' : API_MODE ? 'Новые правила действуют на новые заказы; уже оформленные считаются по правилам на момент заказа.' : 'Кабинет покупателя сейчас демо: баллы хранятся в браузере покупателя. Новые правила действуют на новые заказы; уже оформленные считаются по правилам на момент заказа.'}</p>
      {errs.length > 0 && <div class="demo-note" role="alert" style="border-color:#e6b4b4;background:#fdf2f2;color:#8c1c2c;display:block">{errs.map((x) => <div>{x}</div>)}</div>}

      <div class="panel">
        <h2>Бонусы</h2>
        <div class="fgrid">
          <label class="f"><span>Сколько процентов заказа можно оплатить баллами</span><input inputMode="decimal" value={d.maxRedeemPercent} onInput={(e) => set({ maxRedeemPercent: val(e) })} /></label>
          <label class="f"><span>Баллы за регистрацию</span><input inputMode="numeric" value={d.signupBonus} onInput={(e) => set({ signupBonus: val(e) })} /></label>
        </div>
        <p class="muted" style="margin:10px 0 0">1 балл = 1 ₽. Покупатель сам вводит, сколько баллов списать, но не больше этой доли суммы заказа и не больше своего баланса.</p>
      </div>

      <div class="panel">
        <h2>Статусы</h2>
        <p class="muted" style="margin:-4px 0 12px">Процент баллов с каждого заказа растёт с суммой покупок за всё время. Первый статус – с первого заказа (порог 0 ₽).</p>
        <table class="vt" style="width:100%">
          <thead><tr><th>Название</th><th>Порог покупок, ₽</th><th>Баллы с заказа, %</th><th></th></tr></thead>
          <tbody>
            {d.levels.map((l, i) => (
              <tr>
                <td><input aria-label="Название" value={l.title} onInput={(e) => setLevel(i, { title: val(e) })} /></td>
                <td><input aria-label="Порог, ₽" inputMode="numeric" value={l.fromRub} disabled={i === 0} onInput={(e) => setLevel(i, { fromRub: val(e) })} /></td>
                <td><input aria-label="Процент" inputMode="decimal" value={l.percent} onInput={(e) => setLevel(i, { percent: val(e) })} /></td>
                <td>{i > 0 && <button class="btn ghost" title="Убрать статус" onClick={() => set({ levels: d.levels.filter((_, j) => j !== i) })}>×</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <button class="btn" style="margin-top:10px" onClick={() => {
          const last = p.levels[p.levels.length - 1]!;
          const fromRub = Number.isFinite(last.fromRub) ? last.fromRub + 50_000 : 0;
          const percent = Number.isFinite(last.percent) ? Math.min(100, last.percent + 1) : 0;
          set({ levels: [...d.levels, { id: `level-${Date.now().toString(36)}`, title: 'Новый статус', fromRub: String(fromRub), percent: String(percent) }] });
        }}>+ Добавить статус</button>
      </div>

      <div class="panel">
        <h2>Скидка за сумму заказа</h2>
        <p class="muted" style="margin:-4px 0 12px">Скидка в корзине сама, когда товаров набрано на сумму от порога. Берётся самый большой порог, до которого дотянули. На доставку не действует; промокод и баллы применяются к сумме уже со скидкой.</p>
        {d.volume.length > 0 && (
          <table class="vt" style="width:100%">
            <thead><tr><th>Товаров на сумму от, ₽</th><th>Скидка, %</th><th></th></tr></thead>
            <tbody>
              {d.volume.map((v, i) => (
                <tr>
                  <td><input aria-label="Сумма от, ₽" inputMode="numeric" value={v.fromRub} onInput={(e) => setVol(i, { fromRub: val(e) })} /></td>
                  <td><input aria-label="Скидка, %" inputMode="decimal" value={v.percent} onInput={(e) => setVol(i, { percent: val(e) })} /></td>
                  <td><button class="btn ghost" title="Убрать порог" onClick={() => set({ volume: d.volume.filter((_, j) => j !== i) })}>×</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {d.volume.length < 5 && (
          <button class="btn" style="margin-top:10px" onClick={() => {
            const last = p.volumeDiscounts?.[p.volumeDiscounts.length - 1];
            const fromRub = last && Number.isFinite(last.fromRub) ? last.fromRub + 100_000 : 100_000;
            const percent = last && Number.isFinite(last.percent) ? Math.min(100, last.percent + 3) : 5;
            set({ volume: [...d.volume, { fromRub: String(fromRub), percent: String(percent) }] });
          }}>+ Добавить порог</button>
        )}
      </div>

      <div class="panel">
        <h2>Заказы</h2>
        <div class="fgrid">
          <label class="f"><span>Сколько ждать оплату, дней <em>заказ без оплаты потом отменится, баллы вернутся</em></span><input inputMode="numeric" value={d.paymentDays} onInput={(e) => set({ paymentDays: val(e) })} /></label>
          <label class="f"><span>Баллы за заказ – через сколько дней после доставки</span><input inputMode="numeric" value={d.returnDays} onInput={(e) => set({ returnDays: val(e) })} /></label>
          <label class="f"><span>Этапы заказа сами – через сколько дней <em>«Оплачен» → «Отправлен» → «Доставлен», если этап никто не менял; 0 – выключено</em></span><input inputMode="numeric" value={d.autoAdvanceDays} onInput={(e) => set({ autoAdvanceDays: val(e) })} /></label>
        </div>
      </div>

    </div>
  );
}
