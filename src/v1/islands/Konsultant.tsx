import { useEffect, useRef, useState } from 'preact/hooks';
import { addToCart, cart, sheet, toast } from '../store';
import { v1url } from '../loyalty';
import '../../styles/konsultant.css';

/* Чат с ИИ-консультантом (движок – репозиторий ii-konsultant, служба dvizhok/api.py). Виджет шлёт только номер
   сеанса и вопрос: история разговора живёт на сервере. Ответ – текст и список товаров (uid + подобранный размер);
   фото, цену и «В корзину» карточки берут у самого сайта (/konsultant-tovary.json), цены в чате и на сайте – одни.
   Включается при сборке: PUBLIC_KONSULTANT=<адрес службы>, без переменной виджета на страницах нет. */

interface Tovar { t: string; p: number; po: number | null; i: string; u: string; s: [string, number, number | null][]; l?: string }
interface Kart { uid: string; razmer: string | null }
interface Karta { prichina: string | null; kratko: string | null; tovary: string[] }
interface Msg { rol: 'p' | 'k' | 's'; tekst: string; kartochki?: Kart[]; karta?: Karta | null }
interface Sost { sid: string; msgs: Msg[] }

const KEY = 'ak_v1_konsultant';
const ZHIVET = 12 * 3600 * 1000;
const PRIVET = 'Здравствуйте! Я ИИ-консультант ALEX KROWN. Помогу выбрать вещь, подберу размер по вашим меркам, расскажу про доставку и возврат.';
const PODSKAZKI = ['Какие есть худи?', 'Подберите размер: грудь 98, талия 82', 'Сколько идёт доставка?', 'Позовите менеджера'];
const ZHDEM = ['Смотрю каталог…', 'Сверяю цены и размеры…', 'Пишу ответ…'];
const SBOY = 'Не получилось ответить. Напишите ещё раз чуть позже.';
const rub = (n: number) => n.toLocaleString('ru-RU').replace(/ /g, '\u00a0') + '\u00a0₽';
const optText = (v: string, l?: string) => (l === 'Объём' ? v.replace('ml', ' мл') : l === 'Номинал' ? rub(Number(v)) : v);

function novyySid() {
  const a = new Uint8Array(18);
  crypto.getRandomValues(a);
  return btoa(String.fromCharCode(...a)).replace(/\+/g, '-').replace(/\//g, '_');
}
function zagruzit(): Sost {
  try {
    const d = JSON.parse(localStorage.getItem(KEY) || '');
    if (d && typeof d.sid === 'string' && Array.isArray(d.msgs) && Date.now() - d.ts < ZHIVET) return { sid: d.sid, msgs: d.msgs };
  } catch {
    /* нет сохранённого разговора */
  }
  return { sid: novyySid(), msgs: [] };
}
let tovaryReq: Promise<Record<string, Tovar>> | null = null;
const tovary = () =>
  (tovaryReq ??= fetch(`${v1url('')}konsultant-tovary.json`, { cache: 'no-cache' })
    .then((r) => (r.ok ? r.json() : {}))
    .catch(() => ((tovaryReq = null), {})));

function Kartochka({ k, t, onCart }: { k: Kart; t: Tovar; onCart: () => void }) {
  const [size, setSize] = useState(k.razmer && t.s.some((s) => s[0] === k.razmer) ? k.razmer : t.s.length === 1 ? t.s[0][0] : '');
  const [err, setErr] = useState(false);
  const cur = t.s.find((s) => s[0] === size);
  const price = cur ? cur[1] : t.p;
  const was = cur ? cur[2] : t.po;
  const ot = !cur && new Set(t.s.map((s) => s[1])).size > 1;
  const vKorzine = (!t.s.length || !!size) && cart.value.some((x) => x.uid === k.uid && x.size === size);
  const add = () => {
    if (t.s.length && !size) return setErr(true);
    addToCart({ uid: k.uid, size, title: t.t, price, img: t.i, path: t.u });
    toast.value = null; /* подтверждение – кнопка самой карточки: всплывающая плашка легла бы на поле ввода */
  };
  return (
    <div class="kn-card">
      <a class="kn-card__ph" href={t.u} tabIndex={-1} aria-hidden="true">
        {t.i && <img src={t.i} alt="" width="66" height="88" loading="lazy" decoding="async" />}
      </a>
      <div class="kn-card__b">
        <a class="kn-card__t" href={t.u}>{t.t}</a>
        <p class="kn-card__p">
          {ot ? 'от ' : ''}
          {rub(price)}
          {was && was > price ? <s>{rub(was)}</s> : null}
        </p>
        {t.s.length > 1 && (
          <div class="kn-sizes" role="radiogroup" aria-label={t.l ?? 'Размер'}>
            {t.s.map((s) => (
              <button type="button" role="radio" aria-checked={size === s[0]} class={`kn-size${size === s[0] ? ' is-on' : ''}`} onClick={() => (setSize(s[0]), setErr(false))}>
                {optText(s[0], t.l)}
              </button>
            ))}
          </div>
        )}
        {err && <p class="kn-card__err" role="alert">Выберите размер</p>}
        {vKorzine ? (
          <button type="button" class="kn-btn is-done" onClick={onCart}>В корзине · открыть</button>
        ) : (
          <button type="button" class="kn-btn" onClick={add}>В корзину</button>
        )}
      </div>
    </div>
  );
}

export default function Konsultant({ api, policyHref }: { api: string; policyHref: string }) {
  const [open, setOpen] = useState(false);
  const [st, setSt] = useState<Sost | null>(null);
  const [busy, setBusy] = useState(false);
  const [zhdem, setZhdem] = useState(0);
  const [text, setText] = useState('');
  const [tov, setTov] = useState<Record<string, Tovar>>({});
  const log = useRef<HTMLDivElement>(null);
  const inp = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  const otkryt = () => {
    if (!st) setSt(zagruzit());
    tovary().then(setTov);
    setOpen(true);
  };
  useEffect(() => {
    if (!st) return;
    try {
      localStorage.setItem(KEY, JSON.stringify({ sid: st.sid, msgs: st.msgs.slice(-40), ts: Date.now() }));
    } catch {
      /* приватный режим – разговор живёт до закрытия вкладки */
    }
  }, [st]);
  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight });
  }, [st, busy, open, tov]);
  useEffect(() => {
    if (!open) return;
    const phone = matchMedia('(max-width: 767px)');
    if (!phone.matches) inp.current?.focus();
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    /* телефон: окно во весь экран и ровно по видимой области – клавиатура не закрывает поле ввода */
    const vv = window.visualViewport;
    const fit = () => {
      const el = panel.current;
      if (!el) return;
      el.style.height = vv && phone.matches ? `${vv.height}px` : '';
      el.style.top = vv && phone.matches ? `${vv.offsetTop}px` : '';
    };
    addEventListener('keydown', esc);
    vv?.addEventListener('resize', fit);
    vv?.addEventListener('scroll', fit);
    fit();
    document.documentElement.classList.add('kn-open');
    return () => {
      removeEventListener('keydown', esc);
      vv?.removeEventListener('resize', fit);
      vv?.removeEventListener('scroll', fit);
      document.documentElement.classList.remove('kn-open');
    };
  }, [open]);
  useEffect(() => {
    if (!busy) return;
    setZhdem(0);
    const h = setInterval(() => setZhdem((n) => Math.min(n + 1, ZHDEM.length - 1)), 3500);
    return () => clearInterval(h);
  }, [busy]);

  const dobavit = (m: Msg) => setSt((s) => (s ? { ...s, msgs: [...s.msgs, m] } : s));
  const otpravit = async (v: string) => {
    v = v.trim();
    if (!v || busy || !st) return;
    setText('');
    dobavit({ rol: 'p', tekst: v });
    setBusy(true);
    const ac = new AbortController();
    const h = setTimeout(() => ac.abort(), 120000);
    try {
      const r = await fetch(api, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sid: st.sid, vopros: v }), signal: ac.signal });
      const d = await r.json().catch(() => ({}));
      if (r.ok && typeof d.tekst === 'string') dobavit({ rol: 'k', tekst: d.tekst, kartochki: Array.isArray(d.kartochki) ? d.kartochki : [], karta: d.karta ?? null });
      else dobavit({ rol: 's', tekst: typeof d.tekst === 'string' ? d.tekst : SBOY });
    } catch {
      dobavit({ rol: 's', tekst: 'Нет связи. Проверьте интернет и напишите ещё раз.' });
    } finally {
      clearTimeout(h);
      setBusy(false);
    }
  };
  const vKorzinu = () => {
    setOpen(false);
    sheet.value = 'cart';
  };

  return (
    <div class="kn">
      {!open && (
        <button type="button" class="kn-fab" onClick={otkryt} aria-label="Открыть чат с консультантом">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11.5a7.5 7.5 0 0 1-10.9 6.7L4 19.5l1.4-4.3A7.5 7.5 0 1 1 20 11.5z" /><path d="M9 10.5h6M9 13.5h3.5" /></svg>
          <span>Консультант</span>
        </button>
      )}
      {open && st && (
        <div class="kn-panel" ref={panel} role="dialog" aria-label="Чат с консультантом ALEX KROWN">
          <header class="kn-hd">
            <div>
              <p class="kn-hd__t">Консультант</p>
              <p class="kn-hd__s">Отвечает нейросеть · сложный вопрос передаст менеджеру</p>
            </div>
            <button type="button" class="kn-ic" onClick={() => setSt({ sid: novyySid(), msgs: [] })} disabled={busy} aria-label="Начать новый диалог" title="Новый диалог">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.6-5.9M4 4.5v4h4" /></svg>
            </button>
            <button type="button" class="kn-ic" onClick={() => setOpen(false)} aria-label="Закрыть чат">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
            </button>
          </header>
          <div class="kn-log" ref={log} aria-live="polite">
            <div class="kn-msg kn-msg--k"><p>{PRIVET}</p></div>
            {st.msgs.length === 0 && (
              <div class="kn-hints">
                {PODSKAZKI.map((p) => (
                  <button type="button" class="kn-hint" onClick={() => otpravit(p)}>{p}</button>
                ))}
              </div>
            )}
            {st.msgs.map((m, n) => (
              <div class={`kn-msg kn-msg--${m.rol}`} key={`${st.sid}:${n}`}>
                <p>{m.tekst}</p>
                {m.kartochki?.map((k) => tov[k.uid] && <Kartochka key={k.uid} k={k} t={tov[k.uid]} onCart={vKorzinu} />)}
                {m.karta && (
                  <div class="kn-karta">
                    <p class="kn-karta__h">Демо · так вопрос придёт менеджеру в Telegram</p>
                    {m.karta.prichina && <p><b>Причина:</b> {m.karta.prichina}</p>}
                    {m.karta.kratko && <p><b>Вопрос:</b> {m.karta.kratko}</p>}
                    {m.karta.tovary?.length > 0 && <p><b>Товары:</b> {m.karta.tovary.join(', ')}</p>}
                  </div>
                )}
              </div>
            ))}
            {busy && (
              <div class="kn-msg kn-msg--k kn-wait">
                <i /><i /><i />
                <span>{ZHDEM[zhdem]}</span>
              </div>
            )}
          </div>
          <form class="kn-form" onSubmit={(e) => (e.preventDefault(), otpravit(text))}>
            <input ref={inp} type="text" value={text} onInput={(e) => setText((e.target as HTMLInputElement).value)} maxLength={500} placeholder="Ваш вопрос" aria-label="Ваш вопрос" autocomplete="off" enterkeyhint="send" />
            <button type="submit" class="kn-send" disabled={busy || !text.trim()} aria-label="Отправить">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
            </button>
          </form>
          <p class="kn-note">
            Не пишите в чат данные карт и пароли. <a href={policyHref}>Политика конфиденциальности</a>
          </p>
        </div>
      )}
    </div>
  );
}
