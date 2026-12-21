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
  local command
  command="$(desktop_quote "$root/scripts/launch-linux.sh")"
  cat > "$launcher" <<EOF
[Desktop Entry]
Type=Application
Name=AlexandriaLib
Comment=Библиотека и локальная озвучка
Exec=$command --start
Terminal=true
Categories=Office;Education;
Actions=ManageShortcuts;

[Desktop Action ManageShortcuts]
Name=Управление ярлыками
Exec=$command --shortcuts
EOF
  chmod +x "$root/scripts/launch-linux.sh" "$launcher"
}

install_shortcut() {
  local destination
  if [[ "$1" == desktop ]]; then
    destination="$(xdg-user-dir DESKTOP 2>/dev/null || true)"
    if [[ -z "$destination" ]]; then destination="$HOME/Desktop"; fi
  else
    destination="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
  fi
  mkdir -p -- "$destination"
  cp -- "$launcher" "$destination/AlexandriaLib.desktop"
  chmod +x "$destination/AlexandriaLib.desktop"
  printf '  Ярлык создан: %s\n' "$destination/AlexandriaLib.desktop"
}

manage_shortcuts() {
  if [[ ! -f "$launcher" ]]; then create_launcher; fi
  printf '\n  AlexandriaLib\n  1  Ярлык на рабочем столе\n  2  Добавить в меню приложений\n  3  Создать оба ярлыка\n  0  Пропустить\n'
  local choice
  if ! read -r -p '  Выберите действие: ' choice </dev/tty; then return; fi
  case "$choice" in
    1) install_shortcut desktop ;;
    2) install_shortcut applications ;;
    3) install_shortcut desktop; install_shortcut applications ;;
    0|'') ;;
    *) printf '  Неизвестный пункт.\n' >&2 ;;
  esac
}

case "${1:---start}" in
  --start) cd -- "$root"; exec npm start ;;
  --create-launcher) create_launcher ;;
  --shortcuts) manage_shortcuts ;;
  --offer-shortcuts) if ( : </dev/tty ) 2>/dev/null; then manage_shortcuts; fi ;;
  *) printf 'Использование: %s [--start|--create-launcher|--shortcuts|--offer-shortcuts]\n' "$0" >&2; exit 2 ;;
esac
