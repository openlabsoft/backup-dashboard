#!/bin/sh
# Installs what start.sh is missing: install.sh node, or install.sh git.
# Node.js goes into the folder .node here, so it needs no rights and leaves the rest of the computer alone. Git comes from the system.
cd "$(dirname "$0")" || exit 1

get() { if command -v curl >/dev/null 2>&1; then curl -fsSL "$1"; else wget -qO- "$1"; fi; }
sum() { if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1"; else shasum -a 256 "$1"; fi | cut -d" " -f1; }

node() {
  case "$(uname)" in Linux) system=linux ;; Darwin) system=darwin ;; *) return 1 ;; esac
  case "$(uname -m)" in x86_64 | amd64) kind=x64 ;; aarch64 | arm64) kind=arm64 ;; *) return 1 ;; esac
  from=https://nodejs.org/dist/latest-v24.x
  sums=$(get $from/SHASUMS256.txt) || return 1
  line=$(echo "$sums" | grep -- "-$system-$kind.tar.gz$") || return 1
  file=${line##* }
  echo "Installing Node.js: $from/$file"
  new=$(mktemp -d ./.node-XXXXXX) || return 1
  if get "$from/$file" >"$new/node.tar.gz" && [ "$(sum "$new/node.tar.gz")" = "${line%% *}" ] && tar -xzf "$new/node.tar.gz" -C "$new" --strip-components=1 && "$new/bin/node" -v >/dev/null 2>&1; then
    rm -rf "$new/node.tar.gz" .node && chmod 755 "$new" && mv "$new" .node
  else
    rm -rf "$new"
    return 1
  fi
}

root() {
  if [ "$(id -u)" = 0 ]; then "$@"
  elif ! command -v sudo >/dev/null 2>&1; then return 1
  elif [ -t 0 ]; then sudo "$@"
  else sudo -n "$@"; fi # nobody is there to type a password
}

git() {
  echo "Installing Git"
  if [ "$(uname)" = Darwin ]; then
    if command -v brew >/dev/null 2>&1 && [ "$(id -u)" != 0 ]; then brew install git; return; fi
    xcode-select --install # Apple's own window does the rest
    return
  fi
  if command -v apt-get >/dev/null 2>&1; then root apt-get update -q; root apt-get install -y -q git
  elif command -v dnf >/dev/null 2>&1; then root dnf install -y git
  elif command -v yum >/dev/null 2>&1; then root yum install -y git
  elif command -v zypper >/dev/null 2>&1; then root zypper --non-interactive install git
  elif command -v pacman >/dev/null 2>&1; then root pacman -S --noconfirm git
  elif command -v apk >/dev/null 2>&1; then root apk add git
  else return 1; fi
}

case "$1" in node) node ;; git) git ;; *) exit 1 ;; esac
