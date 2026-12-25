# shellcheck shell=sh
# Shared by the entrypoint and api/studstash-url (sourced, never run): the Studstash address and the page's
# Content-Security-Policy (#97, #185). The policy is a <meta> tag in index.html, so the copy of index.html
# that lighttpd serves (/tmp/studbench/index.html) is made from the original with the Studstash origin added
# to connect-src. Only a plain http(s) host[:port] is taken over, so a config value cannot add anything else.

# the origin of an address ("http://host:port"), empty when it is not a plain http(s) address
studstash_origin() {
  printf '%s' "$1" | jq -Rr 'capture("^(?<o>https?://[A-Za-z0-9.\\-\\[\\]:]+)([/?#]|$)") | .o // ""' 2>/dev/null || true
}

# is $1 an address Studbench accepts: empty, or http(s)://host[:port] with an optional path, at most 200 characters
studstash_valid() {
  [ -z "$1" ] && return 0
  case $1 in *[[:space:][:cntrl:]]*) return 1 ;; esac
  [ ${#1} -le 200 ] && [ -n "$(studstash_origin "$1")" ]
}

# write the served index.html: $1 original, $2 destination, $3 origin ('' = none)
studstash_write_index() {
  sed "s#connect-src 'self' blob:#connect-src 'self' blob: $3#" "$1" > "$2.new" && mv "$2.new" "$2"
}
