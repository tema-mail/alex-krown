#!/bin/sh
# Обложка для ссылок в соцсетях и мессенджерах: public/v1/og-cover.jpg, 1200x630.
# Кадры – из видео первого экрана главной (public/concepts/video), логотип – concepts/img/logo.svg.
# Нужны ffmpeg, ImageMagick (convert) и rsvg-convert. Запуск: sh scripts/og-cover.sh
set -e
cd "$(dirname "$0")/.."
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

# колонка: кадр видео в момент T -> 400x630 (кроп по центру)
col() { # $1 – имя видео, $2 – доля длительности, $3 – выходной файл
  d=$(ffprobe -v error -select_streams v:0 -show_entries stream=duration -of csv=p=0 "public/concepts/video/$1.mp4")
  t=$(awk "BEGIN{printf \"%.2f\", $d*$2}")
  ffmpeg -v error -y -ss "$t" -i "public/concepts/video/$1.mp4" -frames:v 1 -q:v 1 "$TMP/raw.png"
  convert "$TMP/raw.png" -gravity center -crop 720x1134+0+0 +repage -resize 400x630^ -gravity center -extent 400x630 "$3"
}

col milan-mfw2025-street 0.10 "$TMP/c1.png"   # женское, полный рост
col campaign-black-street 0.30 "$TMP/c2.png"  # деталь чёрной ткани – подложка логотипа
col hero-black-jacket    0.70 "$TMP/c3.png"   # мужское, чёрный образ

convert "$TMP/c1.png" "$TMP/c2.png" "$TMP/c3.png" +append \
  -modulate 92,104 -fill "#0d0d0d" -colorize 22% "$TMP/base.png"

# мягкое затемнение к центру – чтобы логотип читался поверх кадра
convert -size 1200x630 radial-gradient:white-black -evaluate multiply 0.62 "$TMP/mask.png"
convert -size 1200x630 xc:"#0d0d0d" "$TMP/mask.png" -alpha off -compose copy_opacity -composite "$TMP/veil.png"
convert "$TMP/base.png" "$TMP/veil.png" -compose over -composite "$TMP/lit.png"

rsvg-convert -h 200 public/concepts/img/logo.svg -o "$TMP/logo.png"
convert "$TMP/lit.png" \
  \( "$TMP/logo.png" \( +clone -background black -shadow 70x18+0+0 \) +swap -background none -layers merge +repage \) \
  -gravity center -composite \
  -quality 86 -sampling-factor 4:2:0 -strip -interlace Plane \
  public/v1/og-cover.jpg
identify public/v1/og-cover.jpg
