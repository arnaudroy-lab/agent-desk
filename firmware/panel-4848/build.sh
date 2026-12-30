#!/bin/sh
# Compile le programme de l'écran 4 pouces ; « sh build.sh upload /dev/cu.usbserial-XXXX » le flashe en plus.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
# Seule LVGL est reprise, depuis les exemples Waveshare déjà utilisés par l'écran rond.
lvgl="$here/../vendor/waveshare-1.46/examples/arduino/libraries/lvgl"
build="$here/../build/panel"
sketch="$build/panel-4848"
fqbn=esp32:esp32:esp32s3:FlashSize=16M,PSRAM=opi,PartitionScheme=custom

mkdir -p "$sketch" "$build/libraries"
cp "$here/panel-4848.ino" "$here/board.h" "$here/ui.h" "$here/partitions.csv" "$sketch/"
[ -d "$build/libraries/lvgl" ] || cp -R "$lvgl" "$build/libraries/lvgl"
conf="$build/libraries/lvgl/src/lv_conf.h"
sed -i '' -e 's/\(#define LV_FONT_MONTSERRAT_20 \)0/\11/' -e 's/\(#define LV_FONT_MONTSERRAT_24 \)0/\11/' \
  -e 's/\(#define LV_MEM_CUSTOM \)0/\11/' "$conf"
node "$here/make-assets.mjs" "$sketch/assets.h"
swift "$here/make-fonts.swift" "$sketch/fonts.h"
arduino-cli compile -b "$fqbn" --libraries "$build/libraries" --build-path "$build/out" "$sketch"
if [ "${1:-}" = upload ]; then
  arduino-cli upload -b "$fqbn" -p "$2" --input-dir "$build/out" "$sketch"
fi
