// Сохранение правок админки сайта. Ключ GitHub владельцу больше не нужен (решение владельца 08.12.2026):
// админка отправляет правку на сервер магазина (служба ak-save, адрес /ak-save/* того же домена),
// сервер проверяет логин и пароль входа в админку, кладёт правку коммитом в репозиторий, GitHub Actions
// собирают боевую папку, а таймер на сервере выкладывает её на alex-krown.com – обычно 1–2 минуты.
// Логин и пароль берутся из входа в кабинет (замок lock-admin.mjs кладёт их в sessionStorage/localStorage),
// отдельных ключей и паролей для сохранения нет.
export const API = '/ak-save';
export const PRODUCTS_PATH = 'src/data/v1/products.json';
export const SECTIONS_PATH = 'src/data/v1/sections.json';
export const LOYALTY_PATH = 'src/data/v1/loyalty.json';
/* фото товаров: WebP 960 и 480 px, как у перенесённых (scripts/v1-data.mjs) – сжимаются прямо в браузере */
export const IMG_DIR = 'public/v1/img';

const AUTH_KEY = 'ak_admin_auth';
const KEEP_KEY = 'ak_admin_keep';

/** логин и пароль входа в админку – их положил замок страницы при входе */
function creds(): { login: string; pass: string } | null {
  for (const store of [() => sessionStorage.getItem(AUTH_KEY), () => localStorage.getItem(KEEP_KEY)]) {
    try {
      const a = JSON.parse(store() || 'null');
      if (a && a.login && a.pass) return { login: String(a.login), pass: String(a.pass) };
    } catch {}
  }
  return null;
}

/** есть ли вход, которым можно сохранять (на предпросмотре без службы сохранение просто не ответит) */
export const canSave = () => creds() !== null;

/** Basic с кириллицей: btoa сам UTF-8 не умеет */
function basic({ login, pass }: { login: string; pass: string }): string {
  const bytes = new TextEncoder().encode(`${login}:${pass}`);
  let bin = '';
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return `Basic ${btoa(bin)}`;
}

async function ask<T = any>(path: string, init: RequestInit = {}): Promise<T> {
  const c = creds();
  if (!c) throw new Error('Вход в админку не найден – войдите заново');
  const res = await fetch(API + path, {
    cache: 'no-store',
    ...init,
    headers: { Authorization: basic(c), 'Content-Type': 'application/json', ...(init.headers || {}) },
  });
  if (!res.ok) {
    let text = '';
    try {
      text = (await res.json()).error || '';
    } catch {}
    throw new Error(`${res.status}: ${text || res.statusText}`);
  }
  return res.json();
}

/** Понятный текст ошибки для владельца. */
export function humanError(e: any): string {
  const m = String(e?.message ?? e);
  if (m.startsWith('401')) return 'Вход не подошёл – войдите в админку заново';
  if (m.startsWith('404')) return 'Сохранение работает только на самом сайте (alex-krown.com), на предпросмотре – нет';
  if (m.startsWith('413')) return 'Слишком большая правка – сохраните её частями';
  if (m.startsWith('400')) return m.slice(5) || 'Такую правку сохранять нельзя';
  if (/Failed to fetch|NetworkError/i.test(m)) return 'Сервер не ответил – проверьте интернет и попробуйте ещё раз';
  return m.replace(/^\d+:\s*/, '');
}

/** Свежие данные из ветки main (собранный сайт отстаёт на время сборки). */
export async function readJson<T>(path: string): Promise<T> {
  const r = await ask<{ text: string }>(`/file?path=${encodeURIComponent(path)}`);
  return JSON.parse(r.text);
}

export interface FileChange { path: string; text?: string; base64?: string }

/** Все изменения – одним коммитом, чтобы сайт пересобирался один раз. onSent – доля отправленного (0–100):
    fetch не умеет показывать отправку, поэтому с ним – XMLHttpRequest (прогресс видео и фото, 11.12.2026). */
export async function commit(files: FileChange[], message: string, onSent?: (pct: number) => void): Promise<string> {
  const body = JSON.stringify({ files, message });
  if (!onSent) return (await ask<{ sha: string }>('/commit', { method: 'POST', body })).sha;
  const c = creds();
  if (!c) throw new Error('Вход в админку не найден – войдите заново');
  return new Promise<string>((ok, fail) => {
    const x = new XMLHttpRequest();
    x.open('POST', API + '/commit');
    x.setRequestHeader('Authorization', basic(c));
    x.setRequestHeader('Content-Type', 'application/json');
    x.upload.onprogress = (e) => { if (e.lengthComputable) onSent(Math.min(99, (e.loaded / e.total) * 100)); };
    x.onload = () => {
      let data: any = {};
      try { data = JSON.parse(x.responseText); } catch {}
      if (x.status >= 200 && x.status < 300 && data.sha) { onSent(100); ok(data.sha); }
      else fail(new Error(`${x.status}: ${data.error || x.statusText || 'нет ответа'}`));
    };
    x.onerror = () => fail(new Error('Failed to fetch'));
    x.ontimeout = () => fail(new Error('Failed to fetch'));
    x.send(body);
  });
}

/** Заявка (заказ) магазина – как её отдаёт сервер: ak-zayavki.sql, только то, что оставил покупатель. */
export interface ShopOrder {
  id: string; num: string; placedAt: string; status: string; total: number;
  items: { title: string; qty: number; price: number }[];
  name: string | null; phone: string | null; email: string | null; city: string | null; address: string | null;
  comment: string | null; payment: string | null; delivery: string | null;
  source: string | null; page: string | null; paidAt: string | null;
  /** промокод заказа и скидка по нему на товары (0 – код на доставку); у старых файлов заявок полей нет */
  promoCode?: string | null; promoRub?: number;
  /** Скидка за сумму заказа и её процент (19.12.2026); нет – 0. */
  volumeRub?: number; volumePercent?: number;
  /** номер зарегистрированного покупателя в админке магазина; гость или старый файл заявок – нет */
  customerId?: string | null;
  /** что с заказом делали в админке (служба ak-save, ak_crm.py): этап, статус, комментарии, история */
  crm?: OrderCrm;
}

export interface CrmNote { at: string; who: string; text: string }
export interface OrderCrm {
  stage?: 'new' | 'work' | 'done' | 'lost';
  status?: 'paid' | 'sent' | 'delivered' | 'return' | 'cancelled';
  deliveredAt?: string; comments?: CrmNote[]; log?: CrmNote[]; at?: string;
  /** тестовый заказ: не показывается в «Заявках», «Продажах» и выручке (13.12.2026) */
  test?: boolean;
}

/** Правка заказа из админки: этап заявки, статус продажи или комментарий. Ответ – новая запись заказа. */
export const crmSave = (num: string, kind: 'stage' | 'status' | 'comment' | 'test', value: string | boolean) =>
  ask<{ num: string; crm: OrderCrm; shop?: { ok: boolean; message: string } }>('/crm', { method: 'POST', body: JSON.stringify({ num, kind, value }) });

/** Заявки и заказы боевого магазина: список и время, когда сервер их собрал (обновляет раз в минуту). */
export const zayavki = () => ask<{ orders: ShopOrder[]; at: string }>('/zayavki');

/** Выложена ли на сайт правка этого коммита. Вид ответа – как у прежней проверки сборки. */
export async function buildOf(sha: string): Promise<{ status: string; conclusion: string | null; url: string } | null> {
  const s = await ask<{ deployed: string; done: boolean; failed: boolean }>(`/state?sha=${encodeURIComponent(sha)}`);
  if (s.done) return { status: 'completed', conclusion: 'success', url: '' };
  if (s.failed) return { status: 'completed', conclusion: 'failure', url: '' };
  return { status: 'in_progress', conclusion: null, url: '' };
}

/** Фото → WebP нужной ширины в base64. Chrome, Android, Firefox – штатно через canvas; Safari и любой браузер
    на iPhone canvas в WebP не сохраняют – там WebP собирается из кадра VP8 (webp-vp8.ts). */
export async function toWebp(f: File, width: number): Promise<{ base64: string; w: number; h: number }> {
  const bmp = await createImageBitmap(f);
  let w = Math.min(width, bmp.width);
  let h = Math.round((bmp.height * w) / bmp.width);
  const c = Object.assign(document.createElement('canvas'), { width: w, height: h });
  c.getContext('2d')!.drawImage(bmp, 0, 0, w, h);
  bmp.close?.();
  let blob: Blob | null = await new Promise((ok) => c.toBlob((b) => ok(b), 'image/webp', 0.8));
  if (!blob || blob.type !== 'image/webp') {
    if (w < 2 || h < 2) throw new Error(`«${f.name}» слишком маленькое – нужно фото хотя бы 2×2 px`);
    const { vp8Supported, canvasToWebpVp8 } = await import('./webp-vp8');
    if (!(await vp8Supported(w, h))) throw new Error('этот браузер не умеет сжимать фото – обновите iOS до 16.4 или новее либо загрузите фото с компьютера');
    // VP8 – только чётные стороны и без прозрачности: лишний пиксель срезаем, прозрачное – на белом
    w &= ~1; h &= ~1;
    const e = Object.assign(document.createElement('canvas'), { width: w, height: h });
    const g = e.getContext('2d')!;
    g.fillStyle = '#fff';
    g.fillRect(0, 0, w, h);
    g.drawImage(c, 0, 0);
    blob = await canvasToWebpVp8(e);
  }
  const done = blob;
  const base64 = await new Promise<string>((ok) => {
    const rd = new FileReader();
    rd.onload = () => ok(String(rd.result).split(',')[1]);
    rd.readAsDataURL(done);
  });
  return { base64, w, h };
}

/** Файл → base64 без префикса data:. */
export const fileToBase64 = (f: File) => new Promise<string>((ok, fail) => {
  const rd = new FileReader();
  rd.onload = () => ok(String(rd.result).split(',')[1]);
  rd.onerror = fail;
  rd.readAsDataURL(f);
});

const MAP: Record<string, string> = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya' };
export const slugify = (s: string) => s.toLowerCase().split('').map((c) => MAP[c] ?? c).join('').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'item';

/** Раздел «Метрика»: вкладки EV, собранные службой ak-metrika на сервере (раз в сутки и по «Обновить»). */
export interface MetrikaLive { fetched_at: string | null; last_error?: string | null; errors?: string[]; views: Record<string, string>; running: boolean; same?: boolean }
/** since – время итога из кэша страницы: не изменился – сервер ответит коротко { same: true } */
export const metrika = (since = '') => ask<MetrikaLive>(since ? `/metrika?since=${encodeURIComponent(since)}` : '/metrika');
export const metrikaRefresh = () => ask<{ ok: boolean; running: boolean; note?: string }>('/metrika/refresh', { method: 'POST' });

/** Промокод магазина (15.12.2026): живёт в базе магазина, не в репозитории – ak-save передаёт правку в API админки
    магазина. Поля – как PromotionInput в shop-modules (modules/promotions/api.ts); суммы – целые рубли. */
export interface PromoInput {
  code: string; title: string;
  discount: { kind: 'percent'; percent: number } | { kind: 'amount'; rub: number };
  target: 'items' | 'delivery';
  startsAt?: string; endsAt?: string;
  usageLimit: number | null; perCustomerLimit: number | null; minSubtotalRub: number;
  combineWithBonuses: boolean; releaseOnCancel: boolean;
  scope: { kind: 'all' } | { kind: 'groups'; groups: string[] } | { kind: 'products'; ids: string[] };
  excludeGroups: string[]; note: string; active: boolean;
}
/** В списке – ещё номер, сколько раз использован (оплачен), ждёт оплаты и сумма скидок по оплаченным. */
export interface PromoView extends PromoInput { id: string; used: number; reserved: number; discountTotalRub: number; createdAt: string; updatedAt: string }
export const promoList = () => ask<{ promotions: PromoView[] }>('/promo').then((r) => r.promotions);
export const promoSave = (id: string | null, promo: PromoInput) => ask<{ id: string }>('/promo', { method: 'POST', body: JSON.stringify(id ? { id, promo } : { promo }) }).then((r) => r.id);
export const promoDelete = (id: string) => ask<{ deleted: string }>('/promo', { method: 'POST', body: JSON.stringify({ delete: id }) });
