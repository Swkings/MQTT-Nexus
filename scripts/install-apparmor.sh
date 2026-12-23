#!/usr/bin/env bash
# Opt-in Ubuntu setup for WebKitGTK's bubblewrap sandbox. Run as the desktop user.
set -euo pipefail

fail() { echo "$*" >&2; exit 1; }

preview=false
if [[ ${1:-} == --print ]]; then preview=true; shift; fi
case "${1:---local}" in
  --local) targets=(local) ;;
  --system) targets=(system) ;;
  --both) targets=(local system) ;;
  *) fail "Usage: $0 [--print] [--local | --system | --both]" ;;
esac
(( $# <= 1 )) || fail 'Too many arguments.'

header='abi <abi/4.0>,
include <tunables/global>'
printf '%s\n' "$header"
profiles=()
for target in "${targets[@]}"; do
  if [[ $target == local ]]; then
    binary="${XDG_DATA_HOME:-$HOME/.local/share}/mqtt-nexus/app/mqtt-nexus"
    name="mqtt-nexus-local-$UID"
  else
    binary=/usr/bin/mqtt-nexus
    name=mqtt-nexus
  fi
  [[ $binary == /* && -f $binary && -x $binary && ! -L $binary ]] || fail "Expected installed executable at $binary"
  binary=$(/usr/bin/realpath -e -- "$binary")
  # AppArmor interprets globs and variables even inside double quotes.
  [[ $binary =~ ^/[[:alnum:]_./\ -]+$ ]] || fail "Unsupported AppArmor path: $binary"
  [[ $binary == */mqtt-nexus ]] || fail 'Unexpected executable name.'
  policy="profile $name \"$binary\" flags=(unconfined) {
  userns,
}"
  printf '\n%s\n' "$policy"
  profiles+=("$name" "$policy")
done
if $preview; then exit 0; fi

(( EUID != 0 )) || fail 'Run this command as the desktop user, without sudo.'
[[ -f /etc/apparmor.d/abi/4.0 && -x /usr/sbin/apparmor_parser ]] || fail 'AppArmor 4 is required.'
[[ $(cat /proc/sys/kernel/apparmor_restrict_unprivileged_userns 2>/dev/null) == 1 ]] || fail 'AppArmor user namespace restrictions are not active.'

# Never replace an administrator's existing policy. Stage and load only our profiles.
exec /usr/bin/pkexec /bin/bash -eu -c '
  cd /etc/apparmor.d
  header=$1
  shift
  while (( $# )); do
    name=$1 policy=$2
    shift 2
    tmp=$(mktemp .mqtt-nexus.XXXXXXXX)
    trap "rm -f -- $tmp" EXIT
    printf "%s\n\n%s\n" "$header" "$policy" > "$tmp"
    chmod 0644 "$tmp"
    if [[ -e $name || -L $name ]]; then
      [[ -f $name && ! -L $name ]] && cmp -s "$tmp" "$name" || { echo "Conflicting policy: $name" >&2; exit 1; }
      /usr/sbin/apparmor_parser -r -T "$name"
    else
      ln -T "$tmp" "$name"
      /usr/sbin/apparmor_parser -a -T "$name" || { rm -- "$name"; exit 1; }
    fi
    rm -- "$tmp"
  done
' mqtt-nexus "$header" "${profiles[@]}"
