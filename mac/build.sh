#!/bin/sh
# Compile « Agent Desk RPG.app » pour ce Mac. À relancer si le dossier du projet ou Node change de place.
set -eu
cd "$(dirname "$0")"
root="$(cd .. && pwd)"
node="$(command -v node)"
app="build/Agent Desk RPG.app"

mkdir -p "$app/Contents/MacOS"
swiftc -O AgentDesk.swift -o "$app/Contents/MacOS/AgentDesk"
# Image de l'icône de la barre des menus.
mkdir -p "$app/Contents/Resources"
cp head.png "$app/Contents/Resources/head.png"

# Icône de l'application : macOS attend un .icns contenant toutes les tailles.
set_dir="build/icon.iconset"
mkdir -p "$set_dir"
for size in 16 32 128 256 512; do
  sips -z "$size" "$size" icon.png --out "$set_dir/icon_${size}x${size}.png" >/dev/null
  sips -z $((size * 2)) $((size * 2)) icon.png --out "$set_dir/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil -c icns "$set_dir" -o "$app/Contents/Resources/AppIcon.icns"

plist="$app/Contents/Info.plist"
plutil -create xml1 "$plist"
# plutil échappe lui-même les valeurs : un chemin avec « & » reste valide.
add() { plutil -insert "$1" "$2" "$3" "$plist"; }
add CFBundleExecutable -string AgentDesk
add CFBundleIdentifier -string local.agent-desk
add CFBundleName -string "Agent Desk RPG"
add CFBundlePackageType -string APPL
add CFBundleIconFile -string AppIcon
add LSUIElement -bool true
add NSAppTransportSecurity -json '{"NSAllowsLocalNetworking":true}'
add DeskNode -string "$node"
add DeskRoot -string "$root"
add DeskPath -string "$PATH"

# Signature locale, suffisante pour lancer l'app sur ce Mac.
codesign --force --sign - "$app"
# Sans cela, le Finder garde l'ancienne icône en mémoire.
touch "$app"
echo "Construite : $root/mac/$app"
