import { useEffect, useRef } from 'preact/hooks';

/* Попап загрузки фото и видео товара (владелец 13.12.2026: «нужен прогресс-бар, чтобы я понимал, грузит фото
   или не грузит и сохранилось – сделай попап»). По центру экрана, поверх окна товара, на телефоне и компьютере.
   Три шага: 1 – сжатие фото в браузере, 2 – отправка на сервер (на этих двух вкладку закрывать нельзя),
   3 – файлы на сервере, сайт обновляется сам (можно закрыть). Ошибка – красным, с тем, что делать дальше. */
export type Step = 1 | 2 | 3;
export type PopupState = 'work' | 'ok' | 'done' | 'err';

const STEPS = ['Сжатие фото', 'Загрузка на сервер', 'Обновление сайта'];
const TITLE: Record<PopupState, string> = {
  work: 'Сохраняем – не закрывайте вкладку',
  ok: 'Загружено ✓',
  done: 'Готово – уже на сайте ✓',
  err: 'Не сохранилось',
};

export default function UploadPopup({ state, step, text, pct, hint, onClose }: {
  state: PopupState; step?: Step; text: string; pct?: number; hint?: string; onClose?: () => void;
}) {
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (state !== 'work') btn.current?.focus(); }, [state]);
  const known = typeof pct === 'number';
  const p = known ? Math.max(0, Math.min(100, pct!)) : 0;
  return (
    <div class="upop" role="dialog" aria-modal="true" aria-labelledby="upop-t" onKeyDown={(e) => { if (e.key === 'Escape' && onClose) onClose(); }}>
      <div class={`upop__card upop__card--${state}`}>
        <p class="upop__t" id="upop-t">{TITLE[state]}</p>
        {step && <ol class="upop__steps">
          {STEPS.map((s, i) => {
            const n = (i + 1) as Step;
            const st = state === 'err' && n === step ? 'bad' : n < step || (n === step && state === 'done') ? 'ok' : n === step ? 'now' : '';
            return <li class={st ? `is-${st}` : ''}><span>{st === 'ok' ? '✓' : st === 'bad' ? '!' : n}</span>{s}</li>;
          })}
        </ol>}
        <div class="upop__row" role="status" aria-live="polite">
          <b>{text.charAt(0).toUpperCase() + text.slice(1)}</b>
          {state === 'work' && known && <span class="upop__pct">{Math.round(p)}%</span>}
        </div>
        {state === 'work' && (
          <div class={`upop__bar${known ? '' : ' upop__bar--run'}`} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={known ? Math.round(p) : undefined}>
            <span style={known ? `width:${Math.max(2, p)}%` : ''} />
          </div>
        )}
        {hint && <p class="upop__hint">{hint}</p>}
        {onClose && state !== 'work' && (
          <button ref={btn} type="button" class="btn primary upop__btn" onClick={onClose}>{state === 'err' ? 'Понятно' : 'Закрыть'}</button>
        )}
      </div>
    </div>
  );
}
