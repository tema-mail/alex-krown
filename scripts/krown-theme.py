#!/usr/bin/env python3
"""Вид ALEX KROWN для всей админки (Артём 21.12.2026: «делай теперь всю такую админку для кроуна»).

Стили разделов (admin.css, admin-uni.css, <style> страниц) писались под светлую админку-основу, цвета в них
зашиты прямо в правилах. Скрипт берёт каждое правило с цветом и пишет его копию под html.kt, где цвет заменён
на переменную KROWN из каркаса (src/components/admin/KrownShell.astro): фон карточки, подложка, рамка, текст,
приглушённый, красный, зелёный, янтарный. Так раздел сразу живёт в тёмной и светлой теме.
Основа для других магазинов не меняется: правила действуют только с классом kt на <html> (сборка PUBLIC_ADMIN_THEME=krown).

Запуск после правки стилей разделов: python3 scripts/krown-theme.py → src/styles/admin-krown.css
Ручные правки вида KROWN – в src/styles/admin-krown-hand.css (их скрипт не трогает и вставляет в конец).
"""
import colorsys
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = [
    'src/styles/admin.css', 'src/styles/admin-uni.css',
    'src/pages/v1/admin/index.astro', 'src/pages/v1/admin/metrika.astro', 'src/v1/admin/DemandView.astro',
    'scripts/krown-src-metrika.css',  # стили «Метрики» приходят от службы вместе с HTML – снимок
]
OUT = ROOT / 'src/styles/admin-krown.css'
HAND = ROOT / 'src/styles/admin-krown-hand.css'
# каркас основы – у вида KROWN свой, его правила не переносим
SKIP = re.compile(r'uside|ulist|ulogo|ufoot|utop|usecs|ucrumbs|usite|uback|ulogout|usub|utab|ushade|uburger|uswitch|useg|ubtn|\.uit\b|\.ut\b|ucol|topnav|^:root|^html\.uni body$|^body\.adm$|^\*$|\[hidden\]')
PROPS = re.compile(r'^(color|background|background-color|background-image|border|border-(top|right|bottom|left)(-color)?|border-color|outline|outline-color|box-shadow|fill|stroke|text-decoration-color|caret-color|accent-color)$')
COLOR = re.compile(r'#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b|rgba?\([^)]*\)')


def rgb(c):
    c = c.lower()
    if c.startswith('#'):
        h = c[1:]
        if len(h) == 3:
            h = ''.join(x * 2 for x in h)
        return [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)], 1.0
    n = [float(x) for x in re.findall(r'[\d.]+', c)]
    return [n[0] / 255, n[1] / 255, n[2] / 255], (n[3] if len(n) > 3 else 1.0)


def mix(var, a):
    return f'color-mix(in srgb,var({var}) {round(a * 100)}%,transparent)' if a < 1 else f'var({var})'


def swap(c, prop):
    (r, g, b), a = rgb(c)
    h, l, s = colorsys.rgb_to_hls(r, g, b)
    h *= 360
    bg = prop.startswith('background')
    text = prop in ('color', 'fill', 'stroke', 'caret-color', 'text-decoration-color')
    if prop == 'box-shadow' and l < .2:
        return c  # тени остаются тенями
    if s > .25 and .08 < l < .97:  # цветные
        if h < 20 or h > 335:
            return mix('--warn', .16 * a) if bg and l > .8 else mix('--warn', a)
        if 25 <= h < 65:
            return mix('--amb', .16 * a) if bg and l > .8 else mix('--amb', a)
        if 160 <= h < 200 and l < .45:
            return mix('--tx', a)  # бирюзовый акцент основы – в KROWN молочный
        if 80 <= h < 200:
            return mix('--ok', .16 * a) if bg and l > .8 else mix('--ok', a)
        return mix('--tx', a)
    if l > .93:
        if bg:
            return mix('--card', a)
        return mix('--bg', a) if text else mix('--line', 1)
    if l > .85:
        return mix('--bg2', a) if bg else (mix('--mute', a) if text else mix('--line', 1))
    if l > .45:
        return mix('--line2', a) if bg else (mix('--mute', a) if text else mix('--line2', 1))
    if l > .25:
        return mix('--tx', a) if bg else (mix('--soft', a) if text else mix('--line2', 1))
    if bg and a < 1:
        return c  # затемнение под окнами
    return mix('--tx', a)


def styles(path):
    t = (ROOT / path).read_text() if not str(path).startswith('/') else Path(path).read_text()
    if path.endswith('.astro'):
        return '\n'.join(re.findall(r'<style[^>]*>(.*?)</style>', t, re.S))
    return t


def rules(css):
    """Плоский разбор: правила верхнего уровня и внутри @media (вложенность одна)."""
    css = re.sub(r'/\*.*?\*/', '', css, flags=re.S)
    i, out = 0, []
    while True:
        m = re.search(r'([^{}]+)\{', css[i:])
        if not m:
            break
        head = m.group(1).strip()
        start = i + m.end()
        if head.startswith('@media'):
            depth, j = 1, start
            while depth:
                depth += {'{': 1, '}': -1}.get(css[j], 0)
                j += 1
            out += [(head, s, b) for _, s, b in rules(css[start:j - 1])]
            i = j
            continue
        j = css.index('}', start)
        if not head.startswith('@'):
            out.append(('', head, css[start:j]))
        i = j + 1
    return out


def scope(sel):
    parts = [p.strip() for p in sel.split(',') if p.strip()]
    keep = [p for p in parts if not SKIP.search(p) and not re.match(r'^(from|to|\d+%)$', p)]
    return ','.join('html.kt ' + re.sub(r'^\.adm\s+', '.adm ', p) for p in keep)


def build(srcs, skip=None):
    blocks = {}
    for f in srcs:
        for media, sel, body in rules(styles(f)):
            sc = scope(sel)
            if skip:
                sc = ','.join(x for x in sc.split(',') if x and not skip.search(x))
            if not sc:
                continue
            decl = []
            for d in body.split(';'):
                if ':' not in d:
                    continue
                k, v = d.split(':', 1)
                k = k.strip()
                if PROPS.match(k) and COLOR.search(v):
                    decl.append(f'{k}:' + COLOR.sub(lambda m: swap(m.group(0), k), v.strip()))
            if decl:
                blocks.setdefault(media, []).append(f'{sc}{{{";".join(decl)}}}')
    css = '\n'.join(blocks.get('', []))
    for media, lst in blocks.items():
        if media:
            css += f'\n{media}{{\n' + '\n'.join(lst) + '\n}'
    return css, sum(len(v) for v in blocks.values())


# админка магазина (Заказы, Клиенты) живёт во фрейме – отдельное приложение shop-modules со своим admin.css
SHOP_DIR = Path.home() / 'Sites/shop-modules/apps/admin/src'
SHOP_CSS = SHOP_DIR / 'styles/admin.css'
SHOP_OUT = ROOT / 'src/styles/admin-krown-shop.css'
SHOP_HAND = (
    'html.kt body.adm{background:var(--bg);color:var(--tx);font-family:var(--sans)}\n'
    'html.kt .adm :is(input,select,textarea,button){font-family:var(--sans);color:inherit}\n'
    'html.kt .adm :is(.panel,.kpi,.card){border-radius:18px}\n'
    'html.kt .adm :is(.btn,.seg,.seg button){border-radius:999px}\n'
)


def main():
    head = '/* СГЕНЕРИРОВАНО scripts/krown-theme.py – руками не править (ручное – admin-krown-hand.css).\n   Вид ALEX KROWN: цвета разделов админки → переменные каркаса KrownShell. */\n'
    css, n = build(SRC)
    css = head + css
    if HAND.exists():
        css += '\n\n/* ручное – admin-krown-hand.css */\n' + HAND.read_text()
    OUT.write_text(css + '\n')
    print('правил:', n, '→', OUT.relative_to(ROOT))
    if SHOP_CSS.exists():
        srcs = [str(SHOP_CSS)] + sorted(str(f) for f in SHOP_DIR.glob('**/*.astro'))
        css, n = build(srcs, re.compile(r'topnav'))
        SHOP_OUT.write_text('/* СГЕНЕРИРОВАНО scripts/krown-theme.py из shop-modules/apps/admin/src/styles/admin.css – вид KROWN\n'
                            '   для фрейма «Заказы» и «Клиенты». Переменные (--bg, --tx…) фрейм берёт у страницы-родителя. */\n'
                            + css + '\n' + SHOP_HAND)
        print('фрейм магазина:', n, '→', SHOP_OUT.relative_to(ROOT))


main()
