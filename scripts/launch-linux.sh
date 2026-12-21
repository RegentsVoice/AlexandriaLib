#!/usr/bin/env bash
set -euo pipefail

root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
launcher="$root/AlexandriaLib.desktop"

desktop_quote() {
  local value="$1"
  value="${value//\\/\\\\}"
  value="${value//\"/\\\"}"
  value="${value//\`/\\\`}"
  value="${value//\$/\\\$}"
  value="${value//%/%%}"
  printf '"%s"' "$value"
}

create_launcher() {
  local command icon
  command="$(desktop_quote "$root/scripts/launch-linux.sh")"
  icon="${root//\\/\\\\}/public/logo.png"
  cat > "$launcher" <<EOF
[Desktop Entry]
Type=Application
Name=AlexandriaLib
Comment=Библиотека и локальная озвучка
Exec=$command --start
Icon=$icon
Terminal=true
Categories=Office;Education;
EOF
  chmod +x "$root/scripts/launch-linux.sh" "$launcher"
}

install_desktop_shortcut() {
  local destination
  destination="$(xdg-user-dir DESKTOP 2>/dev/null || true)"
  if [[ -z "$destination" ]]; then destination="$HOME/Desktop"; fi
  mkdir -p -- "$destination"
  if [[ ! "$launcher" -ef "$destination/AlexandriaLib.desktop" ]]; then
    cp -- "$launcher" "$destination/AlexandriaLib.desktop"
  fi
  chmod +x "$destination/AlexandriaLib.desktop"
  printf '  Ярлык создан: %s\n' "$destination/AlexandriaLib.desktop"
}

offer_shortcut() {
  if [[ ! -f "$launcher" ]]; then create_launcher; fi
  local choice
  if ! read -r -p '  Создать ярлык на рабочем столе? [д/Н] ' choice </dev/tty; then return; fi
  case "$choice" in
    д|да|Д|Да|y|Y|yes|YES) install_desktop_shortcut ;;
  esac
}

case "${1:---start}" in
  --start) cd -- "$root"; exec npm start -- --open-browser ;;
  --create-launcher) create_launcher ;;
  --shortcuts) offer_shortcut ;;
  --offer-shortcuts) if ( : </dev/tty ) 2>/dev/null; then offer_shortcut; fi ;;
  *) printf 'Использование: %s [--start|--create-launcher|--shortcuts|--offer-shortcuts]\n' "$0" >&2; exit 2 ;;
esac
