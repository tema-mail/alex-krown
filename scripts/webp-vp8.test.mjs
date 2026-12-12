// WebP для iPhone (src/v1/admin/webp-vp8.ts): перевод цвета по формуле libwebp и обёртка RIFF.
// Сквозная проверка в WebKit (сжатие → коммит) – вручную Playwright, описание в docs/РЕШЕНИЯ.md от 12.12.2026.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rgbaToI420, wrapVp8 } from '../src/v1/admin/webp-vp8.ts';

const px = (r, g, b) => new Uint8ClampedArray(Array.from({ length: 4 }, () => [r, g, b, 255]).flat());

test('цвета как в libwebp: белый, чёрный, красный (BT.601, узкий диапазон)', () => {
  assert.deepEqual([...rgbaToI420(px(255, 255, 255), 2, 2)], [235, 235, 235, 235, 128, 128]);
  assert.deepEqual([...rgbaToI420(px(0, 0, 0), 2, 2)], [16, 16, 16, 16, 128, 128]);
  assert.deepEqual([...rgbaToI420(px(255, 0, 0), 2, 2)], [82, 82, 82, 82, 90, 240]);
});

test('RIFF: заголовок WEBP/VP8, длины, выравнивание нечётного кадра', () => {
  const r = wrapVp8(new Uint8Array([1, 2, 3]));
  const dv = new DataView(r.buffer);
  assert.equal(new TextDecoder().decode(r.slice(0, 4)), 'RIFF');
  assert.equal(new TextDecoder().decode(r.slice(8, 16)), 'WEBPVP8 ');
  assert.equal(dv.getUint32(16, true), 3);
  assert.equal(r.length, 24);
  assert.equal(dv.getUint32(4, true), r.length - 8);
});
