// Видео товара в админке – перенесено из TEYES (~/Sites/teyes-sibir-kod/site/src/islands/admin/media.ts), 19.11.2026.
// С 11.12.2026 принимается любое видео: админка сама переводит его в MP4 (H.264) и сжимает (video-convert.ts),
// превью – первый кадр или своё фото.
import { IMG_DIR, toWebp } from './save';
import { OUT, toMp4 } from './video-convert';

export const VIDEO_DIR = 'public/v1/video/p';
/* владелец 11.12.2026: файл до 100 МБ, одно видео у товара (несколько – закрыто, не вырезано: поднять maxCount), до 15 с */
export const VIDEO = { maxInMb: 100, maxSec: OUT.maxSec, maxCount: 1 };
export const VIDEO_ACCEPT = 'video/*,.mov,.mp4,.m4v,.webm,.mkv,.avi,.3gp,.mts,.wmv';
export const VIDEO_RULE = `Видео – любое, с телефона или компьютера (MP4, MOV с iPhone, WebM, MKV…): админка сама переведёт его в MP4 для всех браузеров и сожмёт. Файл до ${VIDEO.maxInMb} МБ. Длиннее ${VIDEO.maxSec} секунд – останутся первые ${VIDEO.maxSec}. У товара одно видео. На сайте запускается само и без звука; «Со звуком» – покупатель может включить звук. Превью – первый кадр или своё фото.`;

/** Видео в данных товара: файл в public/v1/video/p, превью – имя фото в public/v1/img (без .webp). */
/** pos – место в общем ряду с фото: 0 – обложка, n – после n-го фото (нет – 1, после обложки); main – старая отметка «обложка» */
export type Video = { file: string; poster: string; sound: boolean; pos?: number; main?: boolean };
export type Ready = { name: string; base64: string; url: string };
export type Upload = { path: string; base64: string };

const mb = (b: number) => (b / 2 ** 20).toFixed(1).replace('.', ',');

/** Любое видео → MP4 H.264 (перевод в браузере) → проверка, что получившееся играет. Имя – по содержимому. */
export async function prepareVideo(f: File, note: (text: string, pct?: number) => void): Promise<Ready & { notes: string[] }> {
  if (f.size > VIDEO.maxInMb * 2 ** 20) throw new Error(`«${f.name}»: ${mb(f.size)} МБ – больше ${VIDEO.maxInMb} МБ. Обрежьте видео до ${VIDEO.maxSec} секунд на телефоне или пересохраните его`);
  note(`Читаю «${f.name}»…`);
  const { blob, notes } = await toMp4(f, (pct) => note(`Готовлю видео «${f.name}» – не закрывайте вкладку`, pct));
  const url = URL.createObjectURL(blob);
  const bad = (text: string) => { URL.revokeObjectURL(url); return new Error(`«${f.name}»: ${text}`); };
  await new Promise<void>((ok, fail) => {
    const v = document.createElement('video');
    const t = setTimeout(() => fail(bad('готовое видео не открылось за 15 секунд – попробуйте ещё раз')), 15000);
    v.preload = 'metadata'; v.muted = true;
    v.onloadedmetadata = () => { clearTimeout(t); ok(); };
    v.onerror = () => { clearTimeout(t); fail(bad('готовое видео не открылось в браузере – попробуйте ещё раз или другой браузер')); };
    v.src = url;
  });
  const buf = new Uint8Array(await blob.arrayBuffer());
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-1', buf))].slice(0, 8).map((b) => b.toString(16).padStart(2, '0')).join('');
  let bin = '';
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return { name: `${hash}.mp4`, base64: btoa(bin), url, notes };
}

/** Превью видео – первый кадр (0,1 с, чтобы не взять чёрный), сжатый в WebP 960 px как фото товара. */
export async function firstFrame(url: string, name: string): Promise<Ready> {
  const v = document.createElement('video');
  v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url;
  /* без таймаута iPhone может не прислать событие никогда – и «Сохранить» висела бы заблокированной */
  const wait = (arm: (ok: () => void, fail: (e: Error) => void) => void) => new Promise<void>((ok, fail) => {
    const t = setTimeout(() => fail(new Error('кадр из видео не получен за 8 секунд')), 8000);
    arm(() => { clearTimeout(t); ok(); }, (e) => { clearTimeout(t); fail(e); });
  });
  await wait((ok, fail) => { v.onloadeddata = () => ok(); v.onerror = () => fail(new Error('не удалось взять кадр из видео')); v.load(); });
  v.currentTime = Math.min(0.1, (v.duration || 1) / 2);
  await wait((ok) => { v.onseeked = () => ok(); });
  const c = document.createElement('canvas');
  c.width = v.videoWidth; c.height = v.videoHeight;
  c.getContext('2d')!.drawImage(v, 0, 0);
  const blob: Blob = await new Promise((ok, fail) => c.toBlob((b) => (b ? ok(b) : fail(new Error('не удалось сохранить кадр'))), 'image/jpeg', 0.92));
  const w = await toWebp(new File([blob], 'frame.jpg', { type: 'image/jpeg' }), 960);
  return { name, base64: w.base64, url: URL.createObjectURL(blob) };
}

/** Своё превью: фото → WebP 960 px. */
export async function preparePoster(f: File, name: string): Promise<Ready> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(f.type)) throw new Error(`«${f.name}»: превью – только JPG, PNG или WebP`);
  const w = await toWebp(f, 960);
  return { name, base64: w.base64, url: URL.createObjectURL(f) };
}

/** Новые файлы видео и превью → список для одного коммита. */
export const uploadsOf = (list: { file: string; base64?: string; poster?: { name: string; base64?: string } }[]): Upload[] =>
  list.flatMap((m) => [
    ...(m.base64 ? [{ path: `${VIDEO_DIR}/${m.file}`, base64: m.base64 }] : []),
    ...(m.poster?.base64 ? [{ path: `${IMG_DIR}/${m.poster.name}.webp`, base64: m.poster.base64 }] : []),
  ]);
