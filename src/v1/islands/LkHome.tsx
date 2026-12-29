import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { API_MODE, DataError, getShop, pointsWord, PROGRAM, resetCabinet, STAND, syncSnap, v1url as v1 } from '../loyalty';
import { fmt } from '../store';
import { orderBadge } from './LkDelivery';
import type { Account, ShopApi } from '../../vendor/shop-engine/shop-engine.js';

// Личный кабинет покупателя ALEX KROWN (docs/ПЛАН-ЛК.md, решение 5) – перенос milovini-samara/src/islands/LkHome.tsx:
// оболочка (вкладки, плашка «демо», вход), вход по коду и главная – баланс, статус с прогрессом, последние заказы.
// Страницы /v1/account/* – только в браузере (client:only): данных кабинета в HTML нет. Pages – демо в браузере (путь А),
// сборка PUBLIC_LOYALTY=api – кабинет на сервере (путь Б, docs/ПЛАН-ЛК-СЕРВЕР.md): без «демо», согласие – в verify.

export type LkTab = 'home' | 'points' | 'orders' | 'profile';
const TABS: [LkTab, string, string][] = [
  ['home', 'account', 'Кабинет'],
  ['points', 'account/points', 'Баллы'],
  ['orders', 'account/orders', 'Заказы'],
  ['profile', 'account/profile', 'Профиль'],
];

/** Значок баллов – корона, знак бренда. Цвет – currentColor. */
export const IconCrown = ({ size = 18 }: { size?: number }) => (
  <svg class="crown" width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M2.5 7.5 7.5 12 12 4l4.5 8 5-4.5L19.5 18h-15z" />
    <rect x="4.5" y="19.3" width="15" height="1.9" rx=".4" />
  </svg>
);

export const pts = (n: number) => `${n.toLocaleString('ru-RU')} ${pointsWord(n)}`;
export const dateRu = (iso: string) => new Date(iso).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

function Demo() {
  if (API_MODE) {
    return STAND ? (
      <p class="lk-demo">
        <b>Тестовый стенд.</b> Кабинет и баллы – в базе магазина, заказы и баллы видны в админке магазина.
        Письмо с кодом не уходит на почту – код смотрите в перехватчике писем стенда.
      </p>
    ) : null;
  }
  return (
    <p class="lk-demo">
      <b>Демо-кабинет.</b> Данные хранятся только в этом браузере, письмо с кодом не отправляется – код покажем на экране.
      Кнопки «прошли сутки» перематывают время кабинета вперёд – даты сдвигаются.
    </p>
  );
}

/**
 * Вход (Артём 15.12.2026: «вход по логину и паролю, и сброс пароля»): по умолчанию почта и пароль. Регистрация –
 * почта, пароль, согласие → код из письма (подтверждает почту). «Забыли пароль?» – код + новый пароль (прежние входы
 * закрываются). Вход по коду без пароля – запасной путь. Код: в демо – на экране, на сервере – в письме.
 */
type Mode = 'password' | 'register' | 'reset' | 'code';
const PASSWORD_MIN = 8;
const TITLES: Record<Mode, string> = { password: 'Вход в кабинет', register: 'Регистрация', reset: 'Новый пароль', code: 'Вход по коду' };

function Login({ shop }: { shop: ShopApi }) {
  const [mode, setMode] = useState<Mode>('password');
  /* имя при регистрации обязательно (Артём 16.12.2026: «над почтой Имя, все 3 обязательные»); сервер имя в регистрации
     пока не принимает – сохраняем профилем сразу после кода (обязательность на сервере – ТЕХДОЛГ 16.12) */
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  /* 152-ФЗ ст. 9: почту собираем только с согласием – галочка пустая, без неё код не запросить (регистрация, вход по коду) */
  const [agree, setAgree] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  const [demoCode, setDemoCode] = useState('');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  /* повтор кода – через 60 с; новый код гасит прежний; сервер даёт 3 кода за 15 минут на почту */
  const [wait, setWait] = useState(0);
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => first.current?.focus(), [sent, mode]);
  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  const go = (m: Mode) => {
    setMode(m);
    setSent(null);
    setDemoCode('');
    setError('');
    setNote('');
    setPassword('');
  };
  const guard = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (err) {
      // новая почта в «забыли пароль» – сервер просит согласие: такой почты нет, значит это регистрация
      if (mode === 'reset' && (err as { code?: string }).code === 'consent_required') {
        go('register');
        setError('Такой почты у нас нет – зарегистрируйтесь: придумайте пароль и отметьте согласие');
        return;
      }
      setError(err instanceof Error ? err.message : 'Не получилось, попробуйте ещё раз');
    } finally {
      setBusy(false);
    }
  };
  const submit = (fn: (form: HTMLFormElement) => Promise<void>) => (e: Event) => {
    e.preventDefault();
    const form = e.currentTarget as HTMLFormElement;
    void guard(() => fn(form));
  };
  const field = (form: HTMLFormElement, name: string) => (form.elements.namedItem(name) as HTMLInputElement).value.trim();
  const sendCode = async (to: string, again: boolean) => {
    const r = await shop.requestCode(to);
    setDemoCode(r.demoCode ?? '');
    setSent(to);
    setWait(60);
    setNote(again ? 'Отправили новый код. Действует только код из последнего письма.' : '');
  };
  const pwOk = (v: string) => {
    if (v.length < PASSWORD_MIN) throw new Error(`Пароль – не короче ${PASSWORD_MIN} знаков`);
  };
  const consentLine = (
    <label class="lk-check"><input type="checkbox" checked={agree} onChange={(e) => setAgree((e.target as HTMLInputElement).checked)} />
      <span>Даю согласие на обработку персональных данных (<a href={v1('personal-data-consent')} target="_blank" rel="noopener" class="consent-link" onClick={(e) => e.stopPropagation()}>текст согласия</a>)</span></label>
  );
  const nameInput = (
    <label class="field">Имя
      <input ref={first} type="text" autoComplete="given-name" required maxLength={200} value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} /></label>
  );
  const emailInput = (
    <label class="field">Почта
      <input ref={mode === 'register' ? undefined : first} type="email" autoComplete="email" required maxLength={254} value={email} onInput={(e) => setEmail((e.target as HTMLInputElement).value)} /></label>
  );
  const passwordInput = (label: string, autoComplete: 'current-password' | 'new-password', focus = false) => (
    <label class="field">{label}
      <input ref={focus ? first : undefined} type="password" autoComplete={autoComplete} required maxLength={128} value={password} onInput={(e) => setPassword((e.target as HTMLInputElement).value)} />
      {autoComplete === 'new-password' && <small class="lk-muted">Не короче {PASSWORD_MIN} знаков</small>}</label>
  );

  let body;
  if (mode === 'password') {
    body = (
      <>
        <form class="lk-form" onSubmit={submit(async () => shop.loginPassword(email, password))}>
          {emailInput}
          {passwordInput('Пароль', 'current-password')}
          <button type="submit" class="btn btn--solid" disabled={busy}>Войти</button>
        </form>
        <div class="lk-login__links">
          <button type="button" class="lk-link" onClick={() => go('reset')}>Забыли пароль?</button>
          <button type="button" class="lk-link" onClick={() => go('code')}>Войти по коду из письма</button>
        </div>
        <p class="lk-muted lk-login__or">Нет аккаунта?</p>
        <button type="button" class="btn" onClick={() => go('register')}>Зарегистрироваться</button>
      </>
    );
  } else if (sent === null) {
    body = (
      <form class="lk-form" onSubmit={submit(async () => {
        if (mode === 'register' && !name.trim()) throw new Error('Укажите имя');
        if (mode === 'register') pwOk(password);
        if (mode !== 'reset' && !agree) throw new Error('Нужно согласие на обработку персональных данных');
        await sendCode(email, false);
      })}>
        {mode === 'reset' && <p class="lk-muted">Пришлём код на почту – после него задайте новый пароль.</p>}
        {mode === 'register' && nameInput}
        {emailInput}
        {mode === 'register' && passwordInput('Придумайте пароль', 'new-password')}
        {mode !== 'reset' && consentLine}
        <button type="submit" class="btn btn--solid" disabled={busy}>Получить код</button>
        {mode !== 'reset' && (
          <p class="lk-muted">Регистрируясь, вы принимаете <a href={v1('bonus-rules')} target="_blank" rel="noopener" class="consent-link">правила бонусной</a> и <a href={v1('status-rules')} target="_blank" rel="noopener" class="consent-link">статусной программ</a>.</p>
        )}
      </form>
    );
  } else {
    body = (
      <form class="lk-form" onSubmit={submit(async (form) => {
        if (mode === 'reset') pwOk(password);
        // согласие – галочка шага «почта» (без неё код не запросить); сервер регистрирует только с ним
        const consent = API_MODE && agree ? ({ pdn: true } as const) : undefined;
        await shop.verify(sent, field(form, 'code'), consent, mode === 'code' ? undefined : password);
        if (mode === 'register' && name.trim()) await shop.updateProfile({ name: name.trim() });
      })}>
        {demoCode && <p class="lk-code">Демо: письмо не отправляется. Код для входа – <b>{demoCode}</b></p>}
        <label class="field">Код из письма для {sent}
          <input ref={first} name="code" inputMode="numeric" autoComplete="one-time-code" required maxLength={8} /></label>
        {mode === 'reset' && passwordInput('Новый пароль', 'new-password')}
        {note && <p class="lk-muted" role="status">{note}</p>}
        <button type="submit" class="btn btn--solid" disabled={busy}>{mode === 'register' ? 'Зарегистрироваться' : mode === 'reset' ? 'Сохранить пароль и войти' : 'Войти'}</button>
        <button type="button" class={error ? 'btn' : 'lk-link'} disabled={busy || wait > 0} onClick={() => void guard(() => sendCode(sent, true))}>
          {wait > 0 ? `Отправить код ещё раз – через ${wait} с` : 'Отправить код ещё раз'}
        </button>
        <p class="lk-muted">Письма нет? Проверьте «Спам». Код действует 10 минут.</p>
        <button type="button" class="lk-link" onClick={() => { setSent(null); setDemoCode(''); setNote(''); setError(''); }}>Другая почта</button>
      </form>
    );
  }

  return (
    <div class="lk-login">
      <span class="lk-login__icon"><IconCrown size={40} /></span>
      <h2 class="lk-h2">{TITLES[mode]}</h2>
      {mode !== 'reset' && (
        <p class="lk-muted">
          Копите баллы с каждой покупки: 1 балл = 1 ₽ на следующий заказ. За регистрацию – {PROGRAM.signupBonus} баллов.
        </p>
      )}
      {error && <p class="field__err" role="alert">{error}</p>}
      {body}
      {mode !== 'password' && <button type="button" class="lk-link" onClick={() => go('password')}>← Вход по паролю</button>}
    </div>
  );
}

/** Оболочка страниц кабинета: движок, вход, вкладки, плашка «демо». */
export function LkShell({ active, children }: { active: LkTab; children: (a: Account, shop: ShopApi) => ComponentChildren }) {
  const [shop, setShop] = useState<ShopApi | null>(null);
  const [account, setAccount] = useState<Account | null | undefined>(undefined);
  const [error, setError] = useState('');
  const [canReset, setCanReset] = useState(false);
  const off = useRef<(() => void) | null>(null);

  const open = () => {
    setError('');
    off.current?.();
    getShop()
      .then(async (s) => {
        setShop(s);
        const load = () => s.account().then(setAccount).catch((e: unknown) => setError(e instanceof Error ? e.message : 'Кабинет не ответил'));
        await load();
        off.current = s.subscribe(() => void load());
      })
      .catch((e: unknown) => {
        setCanReset(e instanceof DataError);
        setError(e instanceof Error ? e.message : 'Кабинет не открылся');
      });
  };
  /* сервер: баллы за регистрацию начисляет очередь через пару секунд после входа – пока счёт пуст, дочитываем его,
     иначе новый покупатель видит «0 баллов» вместо обещанных */
  useEffect(() => {
    if (!API_MODE || !shop || !account || PROGRAM.signupBonus <= 0 || account.history.length || account.orders.length) return;
    let n = 0;
    const t = setInterval(() => {
      if (++n > 6) return clearInterval(t);
      shop.account().then((a) => {
        if (a && (a.history.length || a.orders.length)) {
          clearInterval(t);
          setAccount(a);
          void syncSnap(shop);
        }
      }).catch(() => undefined);
    }, 2000);
    return () => clearInterval(t);
  }, [shop, account]);
  useEffect(() => {
    open();
    return () => off.current?.();
  }, []);

  if (error) {
    return (
      <div class="lk-login">
        <p class="field__err" role="alert">{error}</p>
        <button type="button" class="btn" onClick={open}>Повторить</button>
        {canReset && <button type="button" class="lk-link" onClick={() => { resetCabinet(); location.reload(); }}>Сбросить данные кабинета в этом браузере</button>}
      </div>
    );
  }
  if (!shop || account === undefined) return <p class="lk-muted">Открываем кабинет…</p>;
  if (account === null) return (<div class="lk"><Login shop={shop} /><Demo /></div>);
  return (
    <div class="lk">
      <nav class="lk-nav" aria-label="Разделы кабинета">
        {TABS.map(([id, path, label]) => (
          <a href={v1(path)} class={`chip${id === active ? ' is-on' : ''}`} aria-current={id === active ? 'page' : undefined}>{label}</a>
        ))}
        <button type="button" class="lk-nav__out" onClick={() => void shop.logout()}>Выйти</button>
      </nav>
      {children(account, shop)}
      <Demo />
      {!API_MODE && (
        <button type="button" class="lk-link lk-reset" onClick={() => {
          if (confirm('Стереть баллы, заказы и профиль демо-кабинета в этом браузере? Корзина и избранное останутся.')) { resetCabinet(); location.reload(); }
        }}>Сбросить демо-кабинет</button>
      )}
    </div>
  );
}

/** Статус: текущий уровень, полоса до следующего, все уровни. */
export function Tier({ a }: { a: Account }) {
  const cur = a.levels.find((l) => l.title === a.level.title) ?? a.levels[0]!;
  const next = a.next ? a.levels.find((l) => l.title === a.next!.title) : null;
  const progress = next ? Math.min(100, Math.max(0, ((a.spentRub - cur.fromRub) / (next.fromRub - cur.fromRub)) * 100)) : 100;
  return (
    <section class="lk-card lk-tier">
      <p class="label">Ваш статус</p>
      <p class="lk-tier__now"><b>{a.level.title}</b> · {a.level.percent}% баллами с каждого заказа</p>
      <div class="lk-bar" role="progressbar" aria-valuenow={Math.round(progress)} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${progress}%` }} /></div>
      <p class="lk-muted">{a.next ? <>До {a.next.title} ({a.next.percent}%) осталось {fmt(a.next.leftRub)} покупок</> : 'Самый высокий статус – спасибо, что вы с нами'}</p>
      <ol class="lk-levels">
        {a.levels.map((l) => (
          <li class={l.title === a.level.title ? 'is-on' : ''}><b>{l.title}</b><span>{l.percent}%</span><small>{l.fromRub ? `от ${fmt(l.fromRub)}` : 'с первого заказа'}</small></li>
        ))}
      </ol>
    </section>
  );
}

export default function LkHome() {
  return (
    <LkShell active="home">
      {(a) => (
        <div class="lk-grid">
          <section class="lk-card lk-hero">
            <p class="label">{a.profile.name ? `Здравствуйте, ${a.profile.name}` : a.profile.email}</p>
            <p class="lk-bal"><IconCrown size={34} /><b>{a.balance.available.toLocaleString('ru-RU')}</b><span>{pointsWord(a.balance.available)}</span></p>
            <p class="lk-hero__sub">1 балл = 1 ₽ · можно оплатить до {PROGRAM.maxRedeemPercent}% заказа</p>
            {(a.balance.pending > 0 || a.balance.held > 0) && (
              <ul class="lk-hero__more">
                {a.balance.pending > 0 && <li>ждут начисления: <b>{pts(a.balance.pending)}</b></li>}
                {a.balance.held > 0 && <li>отложены на заказ: <b>{pts(a.balance.held)}</b></li>}
              </ul>
            )}
            <a class="btn btn--solid" href={v1('catalog')}>В каталог</a>
          </section>
          <Tier a={a} />
          <section class="lk-card lk-last">
            <div class="lk-card__head"><h2 class="lk-h3">Последние заказы</h2><a href={v1('account/orders')}>Все заказы</a></div>
            {a.orders.length === 0 ? (
              <p class="lk-muted">Заказов пока нет. Оформите первый – баллы начислим после доставки.</p>
            ) : (
              <ul class="lk-mini">
                {a.orders.slice(0, 3).map((o) => (
                  <li><span>№ {o.externalNum ?? o.id} · {dateRu(o.placedAt)}</span><b>{fmt(o.totalRub)}</b><em class={`lk-st ${orderBadge(o).cls}`}>{orderBadge(o).title}</em></li>
                ))}
              </ul>
            )}
          </section>
          <section class="lk-card lk-how">
            <h2 class="lk-h3">Как копить и тратить</h2>
            <ul>
              <li>Баллы начисляются с суммы, оплаченной деньгами, – через {PROGRAM.returnDays === 1 ? 'сутки' : `${PROGRAM.returnDays} дн.`} после доставки.</li>
              <li>Баллами можно оплатить до {PROGRAM.maxRedeemPercent}% следующего заказа.</li>
              <li>Чем больше покупок, тем выше статус и процент.</li>
            </ul>
            <a href={v1('bonus-program')}>Правила бонусной программы</a>
          </section>
        </div>
      )}
    </LkShell>
  );
}
