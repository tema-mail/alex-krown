import { useEffect } from 'preact/hooks';

/* Прогресс загрузки видео и фото в админке (владелец 11.12.2026: «непонятно, оно уже загрузилось и можно
   вкладку закрывать, или ещё не загрузилось… и важно на мобилке»). Три стадии:
   1) перевод видео в MP4 в браузере, 2) отправка на сервер – на этих двух вкладку закрывать НЕЛЬЗЯ,
   3) файл на сервере, сайт собирается сам – вкладку МОЖНО закрыть.
   На телефоне полоса прибита к низу экрана, чтобы была видна при любой прокрутке. */
export type Tone = 'wait' | 'ok' | 'err';

/** over – поверх открытого окна товара (иначе ошибка и сжатие фото прячутся под ним, 12.12.2026). */
export default function Progress({ text, pct, tone = 'wait', hint, onClose, over }: { text: string; pct?: number; tone?: Tone; hint?: string; onClose?: () => void; over?: boolean }) {
  const known = typeof pct === 'number';
  return (
    <div class={`upl upl--${tone}${over ? ' upl--over' : ''}`} role="status" aria-live="polite">
      <div class="upl__row">
        <b>{text}</b>
        {known && <span class="upl__pct">{Math.round(pct!)}%</span>}
        {onClose && <button class="upl__x" type="button" aria-label="Скрыть" onClick={onClose}>×</button>}
      </div>
      {tone === 'wait' && (
        <div class={`upl__bar${known ? '' : ' upl__bar--run'}`} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={known ? Math.round(pct!) : undefined}>
          <span style={known ? `width:${Math.max(2, Math.min(100, pct!))}%` : ''} />
        </div>
      )}
      {hint && <p class="upl__hint">{hint}</p>}
    </div>
  );
}

/** Пока идёт перевод или отправка – браузер переспросит при закрытии вкладки или уходе со страницы. */
export function useLeaveGuard(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    addEventListener('beforeunload', h);
    return () => removeEventListener('beforeunload', h);
  }, [active]);
}
