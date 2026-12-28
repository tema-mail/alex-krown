import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import ProductEditor, { type AdmProduct, type SectionOpt } from './ProductEditor';
import CsvImport, { downloadCsv } from './CsvImport';
import type { Upload } from './media';
import { useLeaveGuard } from './Progress';
import UploadPopup, { type Step } from './UploadPopup';
import { productUrlMap, trimPath } from '../urls';
import { IMG_DIR, PRODUCTS_PATH, SECTIONS_PATH, buildOf, canSave, commit, humanError, readJson, slugify, toWebp, type FileChange } from './save';

/* «Каталоги и товары» магазина «Вариант 1» (по образцу Тильды и админки Elite Rose). Каталоги – из
   src/data/v1/sections.json (товар = uid в списке раздела, может стоять в нескольких), товары –
   src/data/v1/products.json. Сохранение идёт на сервер магазина под тем же входом, что и в админку:
   правка уходит одним коммитом и сама выкладывается на боевой сайт – обычно 1–2 минуты. */

type Raw = Record<string, any> & { uid: string; path: string; title: string; price: number; priceOld: number | null; sizes: any[]; photos: any[]; hidden?: boolean };
type Sec = { path: string; title: string; h1: string; name: string | null; uids: string[] } & Record<string, any>;
/* retry – файлы остались в окне товара, «Сохранить» можно нажать ещё раз (подсказка только тогда) */
type Status = { kind: 'idle' | 'saving' | 'building' | 'done' | 'error'; text: string; sha?: string; pct?: number; media?: boolean; retry?: boolean; step?: Step };

const fmt = (n: number | null) => (n == null ? '–' : n.toLocaleString('ru-RU').replace(/ /g, ' ') + ' ₽');

export default function ProductsAdmin({ items, secs, labels, imgBase, siteBase }: {
  items: Raw[]; secs: Sec[]; labels: Record<string, string>; imgBase: string; siteBase: string;
}) {
  const [raw, setRaw] = useState<Raw[]>(items);
  const [sections, setSections] = useState<Sec[]>(secs);
  const [connected, setConnected] = useState(false);
  const [cur, setCur] = useState('all');
  const [q, setQ] = useState('');
  const [sort, setSort] = useState('site');
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [edit, setEdit] = useState<AdmProduct | null>(null);
  const [csv, setCsv] = useState(false);
  const [newSec, setNewSec] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>({ kind: 'idle', text: '' });
  const busy = useRef(false); // идёт отправка на сервер – другие правки ждут, иначе откат одной сотрёт другую
  const newUid = useRef<{ for: AdmProduct | null; uid: string }>({ for: null, uid: '' }); // повтор нового товара – тот же uid, без дублей
  /* порядок товаров в открытом разделе: правится локально (перетаскивание, ↑ ↓ «Наверх»), на сайт уходит
     одним коммитом по «Сохранить порядок» – иначе каждое движение = отдельная пересборка сайта */
  const [order, setOrder] = useState<string[] | null>(null);
  /* адрес товара на сайте – тем же расчётом, что и сама сборка сайта (urls.ts), по свежим данным */
  const urlMap = useMemo(() => productUrlMap(raw, sections), [raw, sections]);
  const sitePath = (path: string) => urlMap.get(trimPath(path)) ?? trimPath(path);
  const [dragUid, setDragUid] = useState<string | null>(null);
  const [overUid, setOverUid] = useState<string | null>(null);

  /* свежие данные прямо из репозитория: собранный сайт отстаёт на время сборки */
  const reload = async () => {
    const [p, s] = await Promise.all([readJson<Raw[]>(PRODUCTS_PATH), readJson<Sec[]>(SECTIONS_PATH)]);
    setRaw(p);
    setSections(s);
  };
  useEffect(() => {
    if (canSave()) {
      setConnected(true);
      reload().catch((e) => setStatus({ kind: 'error', text: `Не удалось загрузить свежие данные: ${humanError(e)}` }));
    }
  }, []);

  /* пока сжимаем и отправляем – вкладку не закрывать (браузер переспросит); готовое «Сайт обновлён» само уходит */
  useLeaveGuard(status.kind === 'saving');
  useEffect(() => {
    if (status.kind !== 'done') return;
    const t = setTimeout(() => setStatus({ kind: 'idle', text: '' }), 12000);
    return () => clearTimeout(t);
  }, [status.kind]);

  /* ждём, пока правка выложится на сайт: сервер говорит, какой коммит уже на бою */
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
          setStatus((cur) => b.conclusion === 'success'
            ? { kind: 'done', text: 'Сайт обновлён – изменения уже на сайте', media: cur.media, step: 3 }
            : { kind: 'error', text: 'Выложить на сайт не получилось – напишите разработчику', media: cur.media, step: 3 });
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

  /* дерево каталогов: верхние разделы в порядке меню, под ними подразделы */
  const tree: SectionOpt[] = useMemo(() => {
    const top = sections.filter((s) => s.path !== 'catalog' && !s.path.replace(/^catalog\//, '').includes('/'));
    const order = (p: string) => (labels[p] ? Object.keys(labels).indexOf(p) : 99);
    return top
      .sort((a, b) => order(a.path) - order(b.path))
      .flatMap((s) => [
        { path: s.path, label: labels[s.path] || s.name || s.h1, depth: 0 },
        ...sections.filter((x) => x.path.startsWith(s.path + '/')).map((x) => ({ path: x.path, label: (x.name || x.h1).replace(/^./, (c: string) => c.toUpperCase()), depth: 1 })),
      ]);
  }, [sections]);
  const label = (path: string) => tree.find((t) => t.path === path)?.label ?? path;
  const secOf = (uid: string) => sections.filter((s) => s.uids.includes(uid) && s.path !== 'catalog').map((s) => s.path);

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    const inCur = (p: Raw) => (cur === 'all' ? true : cur === 'hidden' ? p.hidden : sections.find((x) => x.path === cur)?.uids.includes(p.uid));
    let out = raw.filter((p) => inCur(p) && (!s || p.title.toLowerCase().includes(s) || p.uid.includes(s)));
    /* «Как на сайте»: раздел – по его списку, «Все товары» – по общему каталогу (страница /catalog/) */
    const op = cur === 'all' ? 'catalog' : cur === 'hidden' ? null : cur;
    if (op && sort === 'site') {
      const ord = order ?? sections.find((x) => x.path === op)?.uids ?? [];
      const at = (u: string) => (ord.indexOf(u) < 0 ? 1e9 : ord.indexOf(u));
      out = [...out].sort((a, b) => at(a.uid) - at(b.uid));
    }
    if (sort === 'price-asc') out = [...out].sort((a, b) => a.price - b.price);
    if (sort === 'price-desc') out = [...out].sort((a, b) => b.price - a.price);
    if (sort === 'name') out = [...out].sort((a, b) => a.title.localeCompare(b.title, 'ru'));
    return out;
  }, [raw, sections, cur, q, sort, order]);

  /** сохранить товары и каталоги (и новые фото) одним коммитом */
  /** rollback – правка из открытого окна товара с фото или видео: при отказе список откатывается,
      а окно с выбранными файлами остаётся – можно нажать «Сохранить» ещё раз (владелец 12.12.2026). */
  const persist = async (nextRaw: Raw[], nextSecs: Sec[], message: string, extra: FileChange[] = [], rollback = false): Promise<boolean> => {
    if (busy.current) { setStatus((s) => (s.kind === 'saving' ? s : { kind: 'error', text: 'Дождитесь, пока закончится загрузка', media: true })); return false; }
    const prevRaw = raw, prevSecs = sections;
    setRaw(nextRaw);
    setSections(nextSecs);
    if (!connected) {
      if (rollback) { setRaw(prevRaw); setSections(prevSecs); }
      setStatus({ kind: 'error', text: rollback ? 'Не сохранилось: войдите в админку заново' : 'Изменение видно только у вас – войдите в админку заново, чтобы оно попало на сайт', media: rollback, retry: rollback });
      return !rollback;
    }
    const media = extra.length > 0;
    const sending = media ? 'Загружаем на сервер – не закрывайте вкладку' : 'Сохраняем…';
    setStatus({ kind: 'saving', text: sending, pct: media ? 0 : undefined, media, step: 2 });
    busy.current = true;
    try {
      const files: FileChange[] = [
        { path: PRODUCTS_PATH, text: JSON.stringify(nextRaw) },
        { path: SECTIONS_PATH, text: JSON.stringify(nextSecs, null, 1) },
        ...extra,
      ];
      const sha = await commit(files, `Админка: ${message}`, media ? (pct) => setStatus({ kind: 'saving', text: pct >= 100 ? 'Сервер сохраняет файлы…' : sending, pct, media, step: 2 }) : undefined);
      setStatus({ kind: 'building', text: media ? 'Фото и видео на сервере – вкладку можно закрыть' : 'Сохранено – вкладку можно закрыть', sha, media, step: 3 });
      return true;
    } catch (e: any) {
      if (rollback) { setRaw(prevRaw); setSections(prevSecs); }
      setStatus({ kind: 'error', text: humanError(e), media, retry: rollback, step: 2 });
      return false;
    } finally {
      busy.current = false;
    }
  };

  /** членство товара в каталогах: добавить в конец нужных, убрать из лишних */
  const placeIn = (secs0: Sec[], uid: string, want: string[]) =>
    secs0.map((s) => {
      if (s.path === 'catalog') return s.uids.includes(uid) ? s : { ...s, uids: [...s.uids, uid] };
      const has = s.uids.includes(uid);
      if (want.includes(s.path) && !has) return { ...s, uids: [...s.uids, uid] };
      if (!want.includes(s.path) && has) return { ...s, uids: s.uids.filter((x) => x !== uid) };
      return s;
    });

  const toAdm = (p: Raw): AdmProduct => ({
    uid: p.uid, path: p.path, title: p.title, price: p.price, priceOld: p.priceOld, sizes: p.sizes ?? [], kind: p.kind ?? '', color: p.color ?? '',
    descr: p.descr ?? '', composition: p.composition ?? '', photos: p.photos ?? [], hidden: !!p.hidden, seoTitle: p.seoTitle ?? '', seoDescr: p.seoDescr ?? '', sections: secOf(p.uid),
    preorder: !!p.preorder, weight: p.weight ?? '', dims: p.dims ?? '', videos: p.videos ?? [],
    sizeTable: p.sizeTable ?? '', sizeChart: p.sizeChart ?? null, optLabel: p.optLabel,
  });

  const save = async (a: AdmProduct, files: File[], extra: Upload[] = []) => {
    if (status.kind === 'saving' || busy.current) return; // второе нажатие «Сохранить», пока сжимаются или уходят фото
    // media: true – ошибка видна поверх окна товара, а не под ним
    if (!a.title.trim()) return setStatus({ kind: 'error', text: 'Укажите название товара', media: true });
    if (!a.price && !a.sizes.some((s) => s.price)) return setStatus({ kind: 'error', text: 'Укажите цену', media: true });
    const opened = edit;
    const isNew = !a.uid;
    if (isNew && newUid.current.for !== opened) newUid.current = { for: opened, uid: String(Date.now()) };
    const uid = isNew ? newUid.current.uid : a.uid;
    const top = a.sections.find((s) => s.startsWith('catalog/man')) ? 'catalog/man' : a.sections.find((s) => s.startsWith('catalog/woman')) ? 'catalog/woman' : 'catalog';
    const path = a.path || `${top}/tproduct/${uid}-${slugify(a.title)}`;
    const photos = [...a.photos];
    const uploads: FileChange[] = [...extra]; // видео и их превью (media.ts)
    let n = photos.reduce((m, ph) => Math.max(m, Number(ph.name.match(/-(\d+)$/)?.[1] ?? 0)), 0) + 1;
    setStatus({ kind: 'saving', text: files.length ? `Сжимаем фото 1 из ${files.length}` : 'Сохраняем…', pct: files.length ? 0 : undefined, media: files.length > 0, step: 1 });
    try {
      for (const [k, f] of files.entries()) {
        setStatus({ kind: 'saving', text: `Сжимаем фото ${k + 1} из ${files.length}`, pct: (k / files.length) * 100, media: true, step: 1 });
        const big = await toWebp(f, 960);
        const small = await toWebp(f, 480);
        const name = `${uid}-${n++}`;
        uploads.push({ path: `${IMG_DIR}/${name}.webp`, base64: big.base64 }, { path: `${IMG_DIR}/${name}-s.webp`, base64: small.base64 });
        photos.push({ name, w: big.w, h: big.h });
      }
    } catch (e: any) {
      return setStatus({ kind: 'error', text: `Фото не сжались: ${e.message}`, media: true, step: 1, retry: true });
    }
    const old = raw.find((x) => x.uid === uid);
    const sizes = a.sizes.filter((s) => s.size.trim()).map((s) => ({ ...s, size: s.size.trim(), price: s.price || a.price }));
    const next: Raw = {
      ...(old ?? { parts: [], sort: 0, sizeChart: null }),
      uid, path, title: a.title.trim(), price: a.price || sizes[0]?.price || 0, priceOld: a.priceOld, sizes, kind: a.kind.trim(), color: a.color.trim(),
      descr: a.descr.trim(), composition: a.composition.trim(), photos, hidden: a.hidden,
      ...(a.seoTitle.trim() ? { seoTitle: a.seoTitle.trim() } : { seoTitle: undefined }), ...(a.seoDescr.trim() ? { seoDescr: a.seoDescr.trim() } : { seoDescr: undefined }),
      preorder: a.preorder || undefined, stock: undefined, weight: a.weight.trim() || undefined, dims: a.dims.trim() || undefined,
      videos: a.videos.length ? a.videos : undefined, sizeTable: a.sizeTable || undefined,
    };
    const nextRaw = isNew ? [next, ...raw] : raw.map((x) => (x.uid === uid ? next : x));
    const keep = uploads.length > 0; // с файлами окно закрывается только после ответа сервера
    if (!keep) setEdit(null);
    // закрываем только то же окно: пока шла загрузка, владелец мог открыть другой товар
    if (await persist(nextRaw, placeIn(sections, uid, a.sections), `${isNew ? 'новый товар' : 'товар'} «${next.title}»`, uploads, keep)) setEdit((e) => (e === opened ? null : e));
  };

  const remove = async (a: AdmProduct) => {
    if (!confirm(`Удалить товар «${a.title}» насовсем? Убрать с сайта на время можно переключателем «На сайте».`)) return;
    setEdit(null);
    await persist(raw.filter((x) => x.uid !== a.uid), sections.map((s) => ({ ...s, uids: s.uids.filter((u) => u !== a.uid) })), `удалён товар «${a.title}»`);
  };
  /* «Копировать товар» как в Тильде (владелец 22.12.2026): копия сохранённого товара со всем – фото, видео, размеры,
     цены, описание, SEO, разделы – сразу появляется рядом с оригиналом и открывается для правки. Копия скрыта,
     пока её не включат: недозаполненный двойник на сайте не нужен. Фото и видео – те же файлы, что у оригинала. */
  const duplicate = async (uid: string) => {
    if (status.kind === 'saving' || busy.current) return;
    const src = raw.find((x) => x.uid === uid);
    if (!src) return;
    let id = String(Date.now());
    while (raw.some((x) => x.uid === id)) id = String(Number(id) + 1);
    const title = `${src.title} (копия)`;
    const top = src.path.includes('/tproduct/') ? src.path.split('/tproduct/')[0] : 'catalog';
    const copy: Raw = { ...JSON.parse(JSON.stringify(src)), uid: id, path: `${top}/tproduct/${id}-${slugify(title)}`, title, hidden: true };
    const at = raw.findIndex((x) => x.uid === uid);
    const nextRaw = [...raw.slice(0, at + 1), copy, ...raw.slice(at + 1)];
    const nextSecs = sections.map((s) => (s.uids.includes(uid) ? { ...s, uids: s.uids.flatMap((u) => (u === uid ? [u, id] : [u])) } : s));
    const secs = secOf(uid);
    setEdit(null);
    setSel(new Set());
    if (await persist(nextRaw, nextSecs, `копия товара «${src.title}»`)) setEdit({ ...toAdm(copy), sections: secs });
  };
  const setHidden = (uids: string[], hidden: boolean) =>
    persist(raw.map((x) => (uids.includes(x.uid) ? { ...x, hidden } : x)), sections, `${hidden ? 'скрыто' : 'показано'} на сайте: ${uids.length} шт.`);
  const addTo = (uids: string[], path: string) =>
    persist(raw, sections.map((s) => (s.path === path ? { ...s, uids: [...s.uids, ...uids.filter((u) => !s.uids.includes(u))] } : s)), `в раздел «${label(path)}»: ${uids.length} шт.`);
  const removeFrom = (uids: string[], path: string) =>
    persist(raw, sections.map((s) => (s.path === path ? { ...s, uids: s.uids.filter((u) => !uids.includes(u)) } : s)), `из раздела «${label(path)}»: ${uids.length} шт.`);

  /* «+ Добавить раздел» как у эталона: выбранные товары сразу попадают в него. Раздел = запись в
     sections.json; открыт каталог – новый станет его подкаталогом, иначе – верхним. Страница раздела
     собирается из sections.json при следующей сборке. */
  const topOf = (path: string) => tree.find((t) => !t.depth && (path === t.path || path.startsWith(t.path + '/')))?.path;
  const createSection = async (name: string) => {
    const t = name.trim();
    if (!t) return;
    const parent = isSection ? topOf(cur) : undefined;
    let path = (parent ? parent + '/' : '') + slugify(t);
    while (sections.some((s) => s.path === path)) path += '-2';
    if (tree.some((x) => (parent ? topOf(x.path) === parent && x.depth : !x.depth) && x.label.toLowerCase() === t.toLowerCase())) return setStatus({ kind: 'error', text: `Раздел «${t}» уже есть` });
    const uids = [...sel];
    setNewSec(null);
    await persist(raw, [...sections, { path, storepart: '', title: '', description: '', h1: `${t} ALEX KROWN`, name: t, uids }], `новый раздел «${t}»${uids.length ? ` + ${uids.length} товаров` : ''}`);
    setSel(new Set());
    setCur(path);
  };

  const allOn = shown.length > 0 && shown.every((p) => sel.has(p.uid));
  const toggle = (uid: string) => {
    const s = new Set(sel);
    s.has(uid) ? s.delete(uid) : s.add(uid);
    setSel(s);
  };
  const blank = (): AdmProduct => ({ uid: '', path: '', title: '', price: 0, priceOld: null, sizes: ['S', 'M', 'L', 'XL'].map((size) => ({ size, price: 0, priceOld: null })), kind: '', color: '', descr: '', composition: '', photos: [], hidden: false, seoTitle: '', seoDescr: '', sections: cur !== 'all' && cur !== 'hidden' ? [cur] : [], preorder: false, weight: '', dims: '', videos: [], sizeTable: '' });
  const count = (path: string) => sections.find((s) => s.path === path)?.uids.length ?? 0;
  const isSection = cur !== 'all' && cur !== 'hidden';

  /* менять порядок можно в разделе и во «Все товары» (порядок общего каталога /catalog/), при сортировке
     «Как на сайте» и без поиска – иначе список не тот, что на сайте */
  const orderPath = cur === 'all' ? 'catalog' : isSection ? cur : null;
  const orderLabel = cur === 'all' ? 'Все товары (общий каталог)' : label(cur);
  const canSort = !!orderPath && sort === 'site' && !q.trim();
  const moveTo = (uid: string, to: number) => {
    const ids = shown.map((p) => p.uid);
    const from = ids.indexOf(uid);
    const at = Math.max(0, Math.min(ids.length - 1, to));
    if (from < 0 || from === at) return;
    ids.splice(from, 1);
    ids.splice(at, 0, uid);
    setOrder(ids);
  };
  const saveOrder = async () => {
    if (!order) return;
    const sec = sections.find((s) => s.path === orderPath);
    if (!sec) return setOrder(null);
    const known = new Set(sec.uids);
    const next = cur === 'all' ? order : order.filter((u) => known.has(u)); // общий каталог – все товары
    const rest = sec.uids.filter((u) => !next.includes(u)); // uid без товара в каталоге – в хвост, как были
    await persist(raw, sections.map((s) => (s.path === orderPath ? { ...s, uids: [...next, ...rest] } : s)), `порядок товаров в «${orderLabel}»`);
    setOrder(null);
  };
  /* уход из раздела с несохранённым порядком – переспросить */
  const openSec = (path: string) => {
    if (path === cur) return;
    if (order && !confirm('Новый порядок не сохранён. Уйти из раздела без сохранения?')) return;
    setOrder(null);
    setCur(path);
  };

  return (
    <div>
      <div class={`sync sync--${connected ? 'on' : 'off'}`}>
        <span class="sync__dot" />
        <span>{connected ? 'Изменения попадают на сайт' : 'Режим просмотра: изменения не сохраняются – войдите в админку заново'}</span>
        {status.kind !== 'idle' && !status.media && <span class={`sync__st sync__st--${status.kind}`}>{status.text}</span>}
      </div>
      {status.media && status.kind !== 'idle' && (
        <UploadPopup
          state={status.kind === 'saving' ? 'work' : status.kind === 'error' ? 'err' : status.kind === 'done' ? 'done' : 'ok'}
          step={status.step}
          text={status.text}
          pct={status.kind === 'saving' ? status.pct : undefined}
          onClose={status.kind === 'saving' ? undefined : () => setStatus({ kind: 'idle', text: '' })}
          hint={status.kind === 'saving' ? 'Не закрывайте вкладку и не блокируйте телефон, пока идёт загрузка.'
            : status.kind === 'building' ? 'Сайт обновится сам за 1–2 минуты – ждать здесь не нужно, окно можно закрыть.'
            : status.kind === 'error' && status.retry && edit ? 'Фото и видео остались в окне товара – нажмите «Понятно», затем «Сохранить» ещё раз.'
            : status.kind === 'error' && status.step && !edit ? 'Видео и фото не загрузились – откройте товар и добавьте их заново.' : undefined}
        />
      )}

      <div class="pa">
        <aside class="pa__side">
          <p class="pa__cap">Разделы</p>
          <button class={cur === 'all' ? 'on' : ''} onClick={() => openSec('all')}>Все товары<span>{raw.length}</span></button>
          {tree.map((t) => (
            <button class={cur === t.path ? 'on' : ''} style={t.depth ? 'padding-left:26px;font-size:12.5px' : ''} onClick={() => openSec(t.path)}>{t.label}<span>{count(t.path)}</span></button>
          ))}
          <button class={cur === 'hidden' ? 'on' : ''} onClick={() => openSec('hidden')}>Скрытые<span>{raw.filter((p) => p.hidden).length}</span></button>
          {newSec === null ? (
            <button class="pa__addpart" onClick={() => setNewSec('')}>+ Добавить раздел</button>
          ) : (
            <form class="pa__newpart" onSubmit={(e) => (e.preventDefault(), createSection(newSec))}>
              <input autoFocus placeholder="Название раздела" value={newSec} onInput={(e) => setNewSec((e.target as HTMLInputElement).value)} />
              <small class="muted">{isSection && topOf(cur) ? `Подраздел в «${label(topOf(cur)!)}»` : 'Верхний раздел – в меню сайта добавляется отдельно'}</small>
              {sel.size > 0 && <small class="muted">Выбранные товары ({sel.size}) попадут в него</small>}
              <div><button class="btn primary" type="submit">Создать</button><button class="btn ghost" type="button" onClick={() => setNewSec(null)}>Отмена</button></div>
            </form>
          )}
        </aside>

        <section class="pa__main">
          <div class="tools">
            <h1>{cur === 'all' ? 'Все товары' : cur === 'hidden' ? 'Скрытые товары' : label(cur)} <span class="muted" style="font-size:15px;font-weight:400">{shown.length}</span></h1>
            <input type="search" placeholder="Название или номер" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} />
            <select value={sort} onChange={(e) => setSort((e.target as HTMLSelectElement).value)} aria-label="Сортировка">
              <option value="site">Как на сайте</option><option value="name">По названию</option>
              <option value="price-asc">Сначала дешевле</option><option value="price-desc">Сначала дороже</option>
            </select>
            <button class="btn" onClick={() => setCsv(true)}>⇪ Импорт CSV</button>
            <button class="btn" onClick={() => downloadCsv(raw, sections, imgBase, siteBase, sitePath)}>⇩ Экспорт CSV</button>
            <button class="btn primary" onClick={() => setEdit(blank())}>+ Добавить товар</button>
          </div>

          {order && (
            <div class="pa__bulk pa__order">
              <b>Порядок изменён</b>
              <span class="muted">На сайте применится после сохранения</span>
              <button class="btn primary" onClick={saveOrder}>Сохранить порядок</button>
              <button class="btn ghost" onClick={() => setOrder(null)}>Отменить</button>
            </div>
          )}
          {!!orderPath && !canSort && !order && <p class="muted pa__hint">Чтобы менять порядок товаров, выберите «Как на сайте» и очистите поиск</p>}
          {canSort && !order && <p class="muted pa__hint">{cur === 'all' ? 'Порядок общего каталога на сайте' : 'Порядок как на сайте'}: перетащите строку или нажмите ↑ ↓ «Наверх», потом «Сохранить порядок»</p>}

          {sel.size > 0 && (
            <div class="pa__bulk">
              <b>Выбрано: {sel.size}</b>
              <button class="btn" onClick={() => (setHidden([...sel], true), setSel(new Set()))}>Скрыть с сайта</button>
              <button class="btn" onClick={() => (setHidden([...sel], false), setSel(new Set()))}>Показать на сайте</button>
              {sel.size === 1 && <button class="btn" onClick={() => duplicate([...sel][0])}>⧉ Копировать товар</button>}
              <select class="btn" value="" onChange={(e) => { const v = (e.target as HTMLSelectElement).value; if (v) (addTo([...sel], v), setSel(new Set())); }}>
                <option value="">Добавить в раздел…</option>{tree.map((t) => <option value={t.path}>{t.depth ? '– ' : ''}{t.label}</option>)}
              </select>
              {isSection && <button class="btn" onClick={() => (removeFrom([...sel], cur), setSel(new Set()))}>Убрать из «{label(cur)}»</button>}
              <button class="btn ghost" onClick={() => setNewSec('')}>+ Новый раздел из выбранных</button>
              <button class="btn ghost" onClick={() => setSel(new Set())}>Снять выбор</button>
            </div>
          )}

          <div class="pt">
            <div class="pt__head">
              <label><input type="checkbox" checked={allOn} onChange={() => setSel(allOn ? new Set() : new Set(shown.map((p) => p.uid)))} aria-label="Выбрать все" /></label>
              <span></span><span>Товар</span><span>Разделы</span><span>Цена</span><span>Наличие</span><span>На сайте</span>
            </div>
            {shown.map((p, i) => (
              <div
                class={`pt__row${sel.has(p.uid) ? ' is-sel' : ''}${p.hidden ? ' is-off' : ''}${dragUid === p.uid ? ' is-drag' : ''}${canSort && dragUid && overUid === p.uid && dragUid !== p.uid ? (shown.findIndex((x) => x.uid === dragUid) < i ? ' is-over-down' : ' is-over-up') : ''}`}
                onClick={() => setEdit(toAdm(p))}
                draggable={canSort}
                onDragStart={canSort ? (e) => { e.dataTransfer?.setData('text/plain', p.uid); if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move'; setDragUid(p.uid); } : undefined}
                onDragOver={canSort ? (e) => { e.preventDefault(); if (overUid !== p.uid) setOverUid(p.uid); } : undefined}
                onDrop={canSort ? (e) => { e.preventDefault(); if (dragUid) moveTo(dragUid, i); setDragUid(null); setOverUid(null); } : undefined}
                onDragEnd={canSort ? () => { setDragUid(null); setOverUid(null); } : undefined}
              >
                <label onClick={(e) => e.stopPropagation()}><input type="checkbox" checked={sel.has(p.uid)} onChange={() => toggle(p.uid)} aria-label={`Выбрать ${p.title}`} /></label>
                {p.photos[0] ? <img class="thumb" src={`${imgBase}/${p.photos[0].name}-s.webp`} alt="" loading="lazy" draggable={false} /> : <span class="thumb" />}
                <div>
                  <span class="pname">{p.title}</span><span class="muted pt__sku">№ {p.uid}{(p.priceOld ?? 0) > p.price && <i class="pt__mark">-{Math.round((1 - p.price / p.priceOld!) * 100)}%</i>}{p.hidden && <i class="pt__off">скрыт</i>}</span>
                  {canSort && (
                    <span class="pt__mv" onClick={(e) => e.stopPropagation()}>
                      <span class="pt__grip" title="Перетащите строку" aria-hidden="true">⠿</span>
                      <b class="pt__pos">{i + 1}</b>
                      <button type="button" disabled={i === 0} onClick={() => moveTo(p.uid, i - 1)} aria-label={`«${p.title}» выше`}>↑</button>
                      <button type="button" disabled={i === shown.length - 1} onClick={() => moveTo(p.uid, i + 1)} aria-label={`«${p.title}» ниже`}>↓</button>
                      <button type="button" disabled={i === 0} onClick={() => moveTo(p.uid, 0)}>Наверх</button>
                    </span>
                  )}
                </div>
                <div>{secOf(p.uid).slice(0, 3).map((s) => <span class="chip">{label(s)}</span>)}{secOf(p.uid).length > 3 && <span class="chip">+{secOf(p.uid).length - 3}</span>}</div>
                <div class="pt__price"><b>{fmt(p.price)}</b>{p.priceOld && <s>{fmt(p.priceOld)}</s>}{p.sizes?.length > 0 && <small class="muted" style="display:block;font-size:11.5px">{p.sizes.map((s: any) => s.size).join(' ')}</small>}</div>
                <span class="muted">{p.preorder ? 'Под заказ' : 'В наличии'}</span>
                <label class="sw" onClick={(e) => e.stopPropagation()} title={p.hidden ? 'Показать на сайте' : 'Скрыть с сайта'}>
                  <input type="checkbox" checked={!p.hidden} onChange={() => setHidden([p.uid], !p.hidden)} /><span />
                </label>
              </div>
            ))}
            {shown.length === 0 && <p class="muted" style="padding:28px;text-align:center">Ничего не найдено</p>}
          </div>
        </section>
      </div>

      {edit && <ProductEditor key={edit.uid || 'new'} product={edit} sections={tree} imgBase={imgBase} siteBase={siteBase} sitePath={sitePath} savedHidden={raw.find((r) => r.uid === edit.uid)?.hidden ?? edit.hidden} onClose={() => setEdit(null)} onSave={save} onDelete={remove} onCopy={(p) => duplicate(p.uid)} />}
      {csv && <CsvImport raw={raw} secs={sections} siteBase={siteBase} sitePath={sitePath} imgBase={imgBase} placeIn={(s, u, w) => placeIn(s as Sec[], u, w)} onApply={(r, s, m) => persist(r as Raw[], s as Sec[], m)} onClose={() => setCsv(false)} />}
    </div>
  );
}
