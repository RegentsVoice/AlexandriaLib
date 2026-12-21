#!/usr/bin/env bash
set -euo pipefail

repo_url="${ALEXANDRIA_REPO:-https://github.com/RegentsVoice/AlexandriaLib.git}"
steps=('Git' 'Node.js' 'Python' 'Проект' 'Пакеты Node.js' 'Окружение Python' 'Пакеты TTS' 'Модели TTS')
expected_seconds=(1 2 2 15 45 15 600 300)
step=0
percent=0
step_started=0
active_pid=''
log_file="$(mktemp "${TMPDIR:-/tmp}/AlexandriaLib-install.XXXXXXXX.log")"
interactive=0
color=0
action_selected=0
cancelled=0
if [[ -t 1 ]]; then
  interactive=1
  if [[ -z "${NO_COLOR:-}" && "${TERM:-}" != dumb ]]; then color=1; fi
fi
cyan='' green='' yellow='' red='' reset=''
if (( color )); then
  cyan=$'\033[36m' green=$'\033[32m' yellow=$'\033[33m' red=$'\033[31m' reset=$'\033[0m'
fi

status() {
  local kind="$1" message="$2" shade=''
  case "$kind" in Step) shade="$cyan";; OK) shade="$green";; Warning) shade="$yellow";; Error) shade="$red";; esac
  printf '  %s[%s]%s %s\n' "$shade" "$kind" "$reset" "$message"
}

choose_action() {
  local action="$1" label choice
  case "$action" in
    install) label='Установить библиотеку';;
    update) label='Обновить библиотеку';;
    *) label='Проверить и восстановить окружение';;
  esac
  action_selected=1
  if ! ( : </dev/tty ) 2>/dev/null; then
    if [[ "$action" == update ]]; then cancelled=1; status Info 'Обновление пропущено без интерактивного терминала.'; fi
    return 0
  fi
  printf '\n  1. %s\n  0. Выход\n' "$label"
  if ! read -r -p '  Выберите действие [1]: ' choice </dev/tty; then cancelled=1; return 0; fi
  if [[ -n "$choice" && "$choice" != 1 ]]; then cancelled=1; status Info 'Действие отменено.'; fi
}

bar() {
  local estimated="${1:-}" elapsed="${2:-}" filled=$((20 * percent / 100)) left right prefix=' ' shade="$cyan"
  printf -v left '%*s' "$filled" ''
  printf -v right '%*s' "$((20 - filled))" ''
  left="${left// /=}"
  right="${right// /-}"
  if [[ "$estimated" == '~' ]]; then prefix='~'; fi
  if (( percent == 100 )); then shade="$green"; fi
  printf '%s[%d/%d] %-18s [%s%s] %s%3d%%%s' "$shade" "$((step + 1))" "${#steps[@]}" "${steps[$step]}" "$left" "$right" "$prefix" "$percent" "$reset"
  if [[ -n "$elapsed" ]]; then printf '  %s' "$elapsed"; fi
}
start_step() {
  percent=0
  step_started=$SECONDS
  status Step "${steps[$step]}"
  if (( interactive )); then printf '\r\033[K'; fi
  bar
  if (( ! interactive )); then printf '\n'; fi
  printf '\n--- %s ---\n' "${steps[$step]}" >> "$log_file"
}
complete_step() {
  if (( interactive )); then
    local p
    for ((p=percent+10; p<100; p+=10)); do
      percent=$p
      printf '\r\033[K'; bar
      sleep 0.02
    done
    printf '\r\033[K'
  fi
  percent=100
  local duration=$((SECONDS - step_started))
  bar '' "$(printf '%02d:%02d' "$((duration / 60))" "$((duration % 60))")"
  printf '\n'
  status OK "$1"
  step=$((step + 1))
  printf 'OK %s\n' "$1" >> "$log_file"
}
on_exit() {
  local code=$?
  if [[ -n "$active_pid" ]]; then kill "$active_pid" 2>/dev/null || true; fi
  if (( code != 0 )); then
    printf '\n%sОшибка установки (код %s).%s\nЖурнал: %s\n' "$red" "$code" "$reset" "$log_file" >&2
    tail -n 12 "$log_file" >&2 || true
  fi
}
trap on_exit EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

task() {

  "$@" </dev/null >>"$log_file" 2>&1 &
  active_pid=$!
  local started=$SECONDS tick=0 elapsed
  if (( interactive )); then
    while kill -0 "$active_pid" 2>/dev/null; do
      percent=$((95 * tick / (tick + expected_seconds[step] * 4 / 3)))
      elapsed="$(printf '%02d:%02d' "$(((SECONDS-started)/60))" "$(((SECONDS-started)%60))")"
      printf '\r\033[K'
      bar '~' "$elapsed"
      sleep 0.25
      tick=$((tick + 1))
    done
  fi
  local code=0
  wait "$active_pid" || code=$?
  active_pid=''
  return "$code"
}

have() { command -v "$1" >/dev/null 2>&1; }
need_root() {
  if [[ "$(id -u)" == 0 ]]; then "$@"
  elif have sudo; then sudo "$@"
  else printf 'Для установки пакетов требуется root или sudo.\n' >&2; return 1
  fi
}
distro_family() {
  local ID=unknown ID_LIKE=''
  if [[ -r /etc/os-release ]]; then . /etc/os-release; fi
  case " $ID $ID_LIKE " in
    *debian*|*ubuntu*|*linuxmint*|*pop*) echo debian ;;
    *fedora*|*rhel*|*centos*|*rocky*|*almalinux*) echo fedora ;;
    *arch*|*manjaro*|*endeavouros*) echo arch ;;
    *) echo unknown ;;
  esac
}
packages() {
  case "$(distro_family)" in
    debian)
      need_root env DEBIAN_FRONTEND=noninteractive apt-get update
      need_root env DEBIAN_FRONTEND=noninteractive apt-get install -y "$@" ;;
    fedora) need_root dnf install -y "$@" ;;
    arch) need_root pacman -S --needed --noconfirm "$@" ;;
    *) printf 'Дистрибутив не поддерживается. Установите вручную: %s\n' "$*" >&2; return 1 ;;
  esac
}
node_supported() {
  have node && have npm && node --no-warnings -e "const [a,b]=process.versions.node.split('.').map(Number); if(a<22||(a===22&&b<13)) process.exit(1); require('node:sqlite')" >/dev/null 2>&1
}
ensure_node() {
  if node_supported; then return; fi
  case "$(distro_family)" in
    debian)
      packages ca-certificates curl gnupg
      need_root mkdir -p /etc/apt/keyrings
      curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key \
        | need_root gpg --batch --yes --dearmor -o /etc/apt/keyrings/nodesource.gpg
      printf '%s\n' 'deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_22.x nodistro main' \
        | need_root tee /etc/apt/sources.list.d/nodesource.list >/dev/null
      packages nodejs ;;
    fedora|arch) packages nodejs npm ;;
    *) printf 'Установите Node.js 22.13+ и npm вручную.\n' >&2; return 1 ;;
  esac
  node_supported || { printf 'Нужен Node.js 22.13+ с node:sqlite. Обновите Node.js и повторите запуск.\n' >&2; return 1; }
}
find_python() {
  local cmd
  for cmd in python3.12 python3.11 python3.10 python3.9 python3; do
    if have "$cmd" && "$cmd" -c 'import sys, venv, ensurepip; sys.exit(0 if sys.version_info >= (3,9) else 1)' >/dev/null 2>&1; then
      command -v "$cmd"
      return 0
    fi
  done
  return 1
}
ensure_python() {
  local py
  if py="$(find_python)"; then return; fi
  case "$(distro_family)" in
    debian) packages python3 python3-venv python3-pip ;;
    fedora) packages python3 python3-pip ;;
    arch) packages python python-pip ;;
    *) printf 'Установите Python 3.9+ с venv и pip вручную.\n' >&2; return 1 ;;
  esac
  py="$(find_python)" && "$py" -c 'import venv, ensurepip' >/dev/null 2>&1 \
    || { printf 'Не найден Python 3.9+ с venv и ensurepip.\n' >&2; return 1; }
}
is_project() {
  [[ -f "$1/package.json" ]] && grep -Eq '"name"[[:space:]]*:[[:space:]]*"alexandria-lib"' "$1/package.json"
}
prepare_project() {
  local target="$1"
  if [[ -e "$target/.git" ]]; then
    is_project "$target" || { printf 'В целевой папке другой проект.\n' >&2; return 1; }
  else
    mkdir -p "$target"
    git -C "$target" init -b main
    git -C "$target" remote add origin "$repo_url"
    git -C "$target" fetch --depth 1 origin 'main:refs/remotes/origin/main'
    git -C "$target" checkout --no-overwrite-ignore -B main --track origin/main
  fi
  is_project "$target"
}

update_project() {
  local dir="$1" branch commit local_version remote_version has_version changes answer
  [[ -e "$dir/.git" ]] || return 0
  if ! have git; then printf '  Git не найден. Проверка обновлений пропущена.\n'; return 0; fi
  branch="$(git -C "$dir" symbolic-ref --quiet --short HEAD || true)"
  if [[ "$branch" != main ]]; then printf '  Проверка пропущена: текущая ветка не main.\n'; return 0; fi
  status Step 'Проверка версии в Git'
  if ! GIT_TERMINAL_PROMPT=0 git -C "$dir" fetch --quiet --no-tags origin main; then
    printf '  Не удалось проверить обновления. Установка продолжится с текущей версией.\n' >&2
    return 0
  fi
  commit="$(git -C "$dir" rev-parse FETCH_HEAD)" || return 1
  if [[ -f "$dir/version" ]]; then local_version="$(tr -d '\r\n' < "$dir/version")"
  else local_version="$(node -e 'process.stdout.write(require("fs").readFileSync(process.argv[1],"utf8") && JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).version)' "$dir/package.json")"; fi
  has_version="$(git -C "$dir" ls-tree --name-only "$commit" -- version)"
  if [[ "$has_version" == version ]]; then remote_version="$(git -C "$dir" show "$commit:version" | tr -d '\r\n')"
  else remote_version="$(git -C "$dir" show "$commit:package.json" | node -e 'process.stdout.write(JSON.parse(require("fs").readFileSync(0,"utf8")).version)')"; fi
  if [[ ! "$local_version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ || ! "$remote_version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
    printf '  Не удалось распознать номер версии.\n' >&2; return 0
  fi
  if ! node -e 'const a=process.argv[1].split(".").map(BigInt), b=process.argv[2].split(".").map(BigInt); const i=a.findIndex((v,i)=>v!==b[i]); process.exit(i>=0 && b[i]>a[i] ? 0 : 1)' "$local_version" "$remote_version"; then
    status OK "Установлена версия $local_version. Обновление не требуется."
    return 0
  fi
  status Info "Установленная версия: $local_version"
  status Warning "Доступна версия $remote_version"
  choose_action update
  if (( cancelled )); then return 0; fi
  if [[ -e "$dir/data/.instance.lock" ]]; then
    printf '  Остановите сервер перед обновлением и повторите установку.\n' >&2; return 0
  fi
  changes="$(git -C "$dir" status --porcelain --untracked-files=normal)" || return 1
  if [[ -n "$changes" ]]; then
    printf '  Есть локальные изменения. Сохраните их в Git перед обновлением.\n' >&2; return 0
  fi
  if ! git -C "$dir" merge-base --is-ancestor HEAD "$commit"; then
    printf '  Невозможно обновить ветку без слияния. Обновите её вручную.\n' >&2; return 0
  fi
  git -C "$dir" merge --ff-only --no-overwrite-ignore "$commit" || return 1
  printf '  Обновлено до версии %s.\n' "$remote_version"
}

printf '\n%s  ALEXANDRIA / LIB%s\n  Установка · Linux\n  ~ Процент оценивается по времени\n' "$cyan" "$reset"
root=''
target="${ALEXANDRIA_DIR:-$PWD/AlexandriaLib}"
if [[ -n "${ALEXANDRIA_DIR:-}" ]]; then
  if is_project "$target"; then root="$(cd "$target" && pwd)"; fi
elif is_project "$PWD"; then root="$PWD"
elif is_project "$target"; then root="$(cd "$target" && pwd)"
else
  script_path="${BASH_SOURCE[0]:-}"
  if [[ -n "$script_path" && -f "$script_path" ]]; then
    candidate="$(cd "$(dirname "$script_path")/.." && pwd)"
    if is_project "$candidate"; then root="$candidate"; fi
  fi
fi

start_step
if [[ -z "$root" ]] && ! have git; then task packages git; fi
if [[ -z "$root" ]]; then have git || { echo 'Git не найден.' >> "$log_file"; exit 1; }; fi
if [[ -n "$root" ]]; then complete_step 'Локальная копия, Git не требуется'
else complete_step "$(git --version)"; fi

start_step
task ensure_node
complete_step "Node.js $(node -v)"

start_step
task ensure_python
ALEXANDRIA_PYTHON="$(find_python)"
export ALEXANDRIA_PYTHON
complete_step "$("$ALEXANDRIA_PYTHON" -V 2>&1)"

start_step
if [[ -z "$root" ]]; then
  root="$target"
  if [[ ! -e "$root/.git" ]]; then
    status Info "Папка установки: $root"
    choose_action install
    if (( cancelled )); then exit 0; fi
    if [[ -d "$root" && -n "$(ls -A -- "$root")" ]]; then
      status Error 'Папка установки уже содержит файлы. Укажите другой путь через ALEXANDRIA_DIR.'
      exit 1
    fi
  fi
  task prepare_project "$root"
  root="$(cd "$root" && pwd)"
fi
complete_step "Проект: $root"
cd "$root"
update_project "$root"
if (( ! action_selected )); then choose_action repair; fi
if (( cancelled )); then exit 0; fi

start_step
if [[ -f package-lock.json ]]; then task npm ci --no-fund --no-audit
else task npm install --no-fund --no-audit; fi
complete_step 'Зависимости Node.js готовы'

start_step
task node scripts/setup-step.js venv
complete_step 'Окружение Python готово'

start_step
task node scripts/setup-step.js packages
complete_step 'Пакеты TTS готовы'

start_step
task node scripts/setup-step.js models
complete_step 'Модели TTS готовы'

if bash "$root/scripts/launch-linux.sh" --create-launcher; then
  bash "$root/scripts/launch-linux.sh" --offer-shortcuts || printf '  Не удалось создать выбранный ярлык.\n' >&2
else
  printf '  Не удалось создать запускатель.\n' >&2
fi

printf '\n  Установка завершена\n  Запуск: cd %q && npm start\n  Адрес:  http://localhost:8766\n  Журнал: %s\n' "$root" "$log_file"
