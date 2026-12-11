// Перегонка любого видео в MP4 (H.264 + AAC) прямо в браузере – WebCodecs через mediabunny.
// Владелец 11.12.2026: «забирай в том формате, который даёт, и переводи в нужный» – чтобы ни он,
// ни заказчик не подгоняли видео руками. Сервер не нагружаем: всё делает браузер того, кто грузит.
// Библиотека тяжёлая – подгружается только когда выбрали видео.

/** Что получаем на выходе (владелец 11.12.2026: «до 15 секунд максимум»): короткая сторона до 720 px, до 15 секунд, до 9 МБ – три видео влезают в одно сохранение (ak-save: 40 МБ на правку). */
export const OUT = { maxSec: 15, maxMb: 9, shortSide: 720, longSide: 1280, audioBitrate: 128_000 };

export type Converted = { blob: Blob; sec: number; notes: string[] };

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

/** Любое видео → MP4 H.264. Уже подходящий MP4 отдаётся как есть, без потери качества. */
export async function toMp4(f: File, progress: (pct: number) => void): Promise<Converted> {
  const mb = await import('mediabunny');
  const bad = (text: string) => new Error(`«${f.name}»: ${text}`);
  const input = new mb.Input({ source: new mb.BlobSource(f), formats: mb.ALL_FORMATS });
  try {
    let vt: Awaited<ReturnType<typeof input.getPrimaryVideoTrack>>;
    try { vt = await input.getPrimaryVideoTrack(); }
    catch { throw bad('не получилось прочитать файл – это не видео или редкий формат (AVI, WMV). Пересохраните его в MP4 или MOV'); }
    if (!vt) throw bad('в файле нет видео');
    const at = await input.getPrimaryAudioTrack().catch(() => null);
    const dur = await input.computeDuration();
    if (!isFinite(dur) || dur <= 0) throw bad('у видео не читается длительность – пересохраните его');
    const end = Math.min(dur, OUT.maxSec);
    const notes: string[] = [];
    if (dur > OUT.maxSec + 0.5) notes.push(`«${f.name}»: ${Math.round(dur)} с – оставлены первые ${OUT.maxSec} секунд`);

    const w = vt.displayWidth, h = vt.displayHeight;
    const scale = Math.min(1, OUT.shortSide / Math.min(w, h), OUT.longSide / Math.max(w, h));
    const ow = even(w * scale), oh = even(h * scale);

    // уже MP4 с H.264 (и AAC или без звука), не больше нужного – кладём как есть
    const isMp4 = /\.(mp4|m4v)$/i.test(f.name) || f.type === 'video/mp4';
    if (isMp4 && vt.codec === 'avc' && (!at || at.codec === 'aac') && scale === 1 && dur <= OUT.maxSec && f.size <= OUT.maxMb * 2 ** 20)
      return { blob: f, sec: dur, notes };

    const audioCodec = at ? await mb.getFirstEncodableAudioCodec(['aac', 'opus'], { bitrate: OUT.audioBitrate }) : null;
    if (at && !audioCodec) notes.push(`«${f.name}»: этот браузер не умеет сохранять звук – видео без звука (в Chrome, Safari или Edge на компьютере и телефоне звук сохраняется)`);
    const budget = Math.floor((OUT.maxMb * 8 * 2 ** 20 * 0.9) / end) - (audioCodec ? OUT.audioBitrate : 0);
    const vb = Math.max(500_000, Math.min(2_500_000, budget));
    if (!(await mb.canEncodeVideo('avc', { width: ow, height: oh, bitrate: vb })))
      throw bad('этот браузер не умеет собирать видео – откройте админку в свежем Chrome, Safari или Edge');

    const output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new mb.BufferTarget() });
    const conv = await mb.Conversion.init({
      input, output, tracks: 'primary', copy: false, showWarnings: false,
      video: { width: ow, height: oh, fit: 'contain', codec: 'avc', quality: new mb.Quality({ bitrate: vb }) },
      audio: audioCodec ? { codec: audioCodec, quality: new mb.Quality({ bitrate: OUT.audioBitrate }) } : { discard: true },
      trim: { start: 0, end },
    });
    const lost = conv.discardedTracks.find((d) => d.track.isVideoTrack());
    if (!conv.isValid || lost) {
      if (lost?.reason === 'undecodable_source_codec')
        throw bad(`браузер не умеет читать кодек «${vt.codec}» (так бывает с HEVC с iPhone в Chrome на Windows) – откройте админку в Safari или на Mac`);
      throw bad('этот браузер не умеет собирать видео – откройте админку в свежем Chrome, Safari или Edge');
    }
    if (at && audioCodec && conv.discardedTracks.some((d) => d.track.isAudioTrack()))
      notes.push(`«${f.name}»: звук в этом формате браузер не прочитал – видео без звука`);
    conv.onProgress = (p) => progress(Math.min(99, Math.round(p * 100)));
    await conv.execute();
    const buf = output.target.buffer;
    if (!buf) throw bad('перевод в MP4 не удался – попробуйте ещё раз');
    return { blob: new Blob([buf], { type: 'video/mp4' }), sec: end, notes };
  } finally {
    input.dispose?.();
  }
}
