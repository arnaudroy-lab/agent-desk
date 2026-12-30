#!/bin/sh
# Compile le programme de l'écran rond ; « sh build.sh upload /dev/cu.usbmodemXXXX » le flashe en plus.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
vendor="$here/../vendor/waveshare-1.46/examples/arduino"
build="$here/../build"
sketch="$build/round-screen"
fqbn=esp32:esp32:esp32s3:CDCOnBoot=cdc,FlashSize=16M,PSRAM=opi,PartitionScheme=app3M_fat9M_16MB

mkdir -p "$sketch" "$build/libraries"
cp "$here/round-screen.ino" "$here/protocol.h" "$sketch/"
# Les pilotes restent ceux de Waveshare : ils sont repris ici au moment de compiler, pas copiés dans le projet.
for name in Display_SPD2010 Touch_SPD2010 I2C_Driver TCA9554PWR LVGL_Driver PWR_Key; do
  cp "$vendor/examples/LVGL_Arduino/$name".* "$sketch/"
done
cp "$vendor/examples/LVGL_Arduino"/esp_lcd_spd2010.* "$sketch/"
# Copie de LVGL avec deux tailles de police en plus.
[ -d "$build/libraries/lvgl" ] || cp -R "$vendor/libraries/lvgl" "$build/libraries/lvgl"
sed -i '' -e 's/\(#define LV_FONT_MONTSERRAT_20 \)0/\11/' -e 's/\(#define LV_FONT_MONTSERRAT_24 \)0/\11/' "$build/libraries/lvgl/src/lv_conf.h"
node "$here/make-heroes.mjs" "$sketch/heroes.h"
arduino-cli compile -b "$fqbn" --libraries "$build/libraries" --build-path "$build/out" "$sketch"
if [ "${1:-}" = upload ]; then
  arduino-cli upload -b "$fqbn" -p "$2" --input-dir "$build/out" "$sketch"
fi
