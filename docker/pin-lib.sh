# shellcheck shell=sh
# Shared by the CGI scripts (sourced, never run): the grown-ups' PIN for kids mode (#83, ADR 0005).
# The PIN itself is never stored or logged: the entrypoint writes only a salted SHA-256 into
# /tmp/studbench/kids.env (mode 600), and this file compares hashes.
[ -f /tmp/studbench/kids.env ] && . /tmp/studbench/kids.env

pin_set() { [ -n "${STUDBENCH_KIDS_PIN_HASH:-}" ]; }

pin_hash() { printf '%s' "${STUDBENCH_KIDS_PIN_SALT:-}$1" | sha256sum | cut -d' ' -f1; }

# 0 when no PIN is set or the candidate is the PIN
pin_ok() {
  pin_set || return 0
  [ -n "$1" ] && [ "$(pin_hash "$1")" = "$STUDBENCH_KIDS_PIN_HASH" ]
}

# After three wrong tries in a row each further try waits one second longer (up to five): called
# before a PIN is checked. The counter is a file in /tmp (gone with the container).
pin_fails_file=/tmp/studbench/pin-fails
pin_delay() {
  n=$(cat "$pin_fails_file" 2>/dev/null || echo 0)
  case $n in ''|*[!0-9]*) n=0 ;; esac
  [ "$n" -lt 3 ] || sleep $(( n - 2 > 5 ? 5 : n - 2 ))
}
pin_failed() {
  n=$(cat "$pin_fails_file" 2>/dev/null || echo 0)
  case $n in ''|*[!0-9]*) n=0 ;; esac
  echo $(( n + 1 )) > "$pin_fails_file"
}
pin_succeeded() { rm -f "$pin_fails_file"; }
