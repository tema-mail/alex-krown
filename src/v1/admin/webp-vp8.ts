/* WebP без canvas.toBlob('image/webp') – для Safari и всех браузеров на iPhone (там один движок WebKit,
   он не умеет сохранять WebP; владелец 12.12.2026: «с телефона фото не грузятся»).
   WebP с потерями – это один ключевой кадр VP8 в обёртке RIFF. Кадр кодирует встроенный видеокодировщик
   браузера (WebCodecs, Safari 16.4+). RGB → YUV считаем сами по формуле libwebp (BT.601, узкий диапазон):
   иначе браузер переводит по своей матрице и цвета одежды на сайте «плывут» (проверено 12.12: 28 дБ против 41).
   Без новых зависимостей. Проверка – scripts/webp-vp8.test.mjs (цвет и RIFF) и сквозной прогон в WebKit. */

/** Можно ли собрать WebP этим способом в текущем браузере. */
export async function vp8Supported(w = 960, h = 960): Promise<boolean> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') return false;
  try {
    return !!(await VideoEncoder.isConfigSupported({ codec: 'vp8', width: w & ~1, height: h & ~1, bitrate: 1_000_000, framerate: 1 })).supported;
  } catch {
    return false;
  }
}

/** RGBA → I420 (Y, затем U и V по 2×2) по формуле libwebp. Ширина и высота – чётные. */
export function rgbaToI420(px: Uint8ClampedArray, w: number, h: number): Uint8Array {
  const out = new Uint8Array((w * h * 3) / 2);
  const cw = w / 2, U = w * h, V = U + (cw * h) / 2;
  for (let i = 0, j = 0; j < w * h; i += 4, j++) out[j] = (16839 * px[i] + 33059 * px[i + 1] + 6420 * px[i + 2] + (16 << 16) + 32768) >> 16;
  const clip = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));
  for (let y = 0; y < h; y += 2) {
    for (let x = 0; x < w; x += 2) {
      const a = (y * w + x) * 4, b = a + w * 4;
      const r = (px[a] + px[a + 4] + px[b] + px[b + 4]) / 4;
      const g = (px[a + 1] + px[a + 5] + px[b + 1] + px[b + 5]) / 4;
      const bl = (px[a + 2] + px[a + 6] + px[b + 2] + px[b + 6]) / 4;
      const o = (y / 2) * cw + x / 2;
      out[U + o] = clip(-0.1482 * r - 0.291 * g + 0.4392 * bl + 128);
      out[V + o] = clip(0.4392 * r - 0.3678 * g - 0.0714 * bl + 128);
    }
  }
  return out;
}

/** Кадр VP8 → файл WebP (RIFF … WEBP, чанк «VP8 »). */
export function wrapVp8(vp8: Uint8Array): Uint8Array {
  const pad = vp8.length & 1;
  const r = new Uint8Array(20 + vp8.length + pad);
  const dv = new DataView(r.buffer);
  r.set([0x52, 0x49, 0x46, 0x46]); // RIFF
  dv.setUint32(4, 12 + vp8.length + pad, true);
  r.set([0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20], 8); // WEBPVP8␠
  dv.setUint32(16, vp8.length, true);
  r.set(vp8, 20);
  return r;
}

async function encodeKey(yuv: Uint8Array, w: number, h: number, bitrate: number): Promise<Uint8Array> {
  let out: Uint8Array | null = null;
  let err: unknown = null;
  const enc = new VideoEncoder({
    output: (ch) => { if (!out) { out = new Uint8Array(ch.byteLength); ch.copyTo(out); } },
    error: (e) => { err = e; },
  });
  let f: VideoFrame | null = null;
  try {
    enc.configure({ codec: 'vp8', width: w, height: h, bitrate, framerate: 1 });
    f = new VideoFrame(yuv, {
      format: 'I420', codedWidth: w, codedHeight: h, timestamp: 0,
      colorSpace: { matrix: 'smpte170m', primaries: 'smpte170m', transfer: 'smpte170m', fullRange: false },
    });
    enc.encode(f, { keyFrame: true });
    await enc.flush();
  } finally {
    f?.close();
    if (enc.state !== 'closed') enc.close();
  }
  if (err || !out) throw new Error('кодировщик не вернул кадр');
  return out;
}

/** Холст (ширина и высота чётные) → WebP. Запас битрейта ×8 на пиксель: на фото 960×1706 в WebKit
    ~190 КБ и 41 дБ – как WebP 0,8 из Chrome на глаз. Вышло больше 0,3 байта на пиксель – второй проход тише. */
export async function canvasToWebpVp8(c: HTMLCanvasElement): Promise<Blob> {
  const { width: w, height: h } = c;
  const px = c.getContext('2d')!.getImageData(0, 0, w, h).data;
  const yuv = rgbaToI420(px, w, h);
  let vp8 = await encodeKey(yuv, w, h, Math.round(w * h * 8));
  if (vp8.length > w * h * 0.3) vp8 = await encodeKey(yuv, w, h, Math.round(w * h * 3));
  return new Blob([wrapVp8(vp8)], { type: 'image/webp' });
}
