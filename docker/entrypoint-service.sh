#!/bin/sh
# Start of the public service image (ADR 0006): writes nothing but config.json and the health file
# into /tmp (a tmpfs is enough with --read-only), then runs lighttpd in the foreground.
# `docker run ... IMAGE studbench-ldraw /data/ldraw` runs the library script once instead.
set -eu

if [ "${1:-}" = studbench-ldraw ]; then
  shift
  exec /usr/local/bin/studbench-ldraw "$@"
fi

run=${STUDBENCH_RUN:-/tmp/studbench}
mkdir -p "$run"
# the browser gets only the mode and where the library is; nothing else can be configured
jq -n --arg url "${STUDBENCH_LDRAW_LIBRARY_URL:-ldraw/}" '{mode: "service", ldrawLibraryUrl: $url}' > "$run/config.json"
echo ok > "$run/health"

if [ -f /data/ldraw/current/LDConfig.ldr ]; then
  library="parts library in /data/ldraw/current: $(sed -n 's/^date=//p' /data/ldraw/VERSION 2>/dev/null | head -n 1) fetched"
else
  library="no parts library in /data/ldraw yet (run studbench-ldraw, see docs); visitors can open complete.zip themselves"
fi
echo "Studbench ${STUDBENCH_VERSION:-dev} (public service) on port ${PORT:-8080}; keeps no data, logs no requests; $library"
exec lighttpd -D -f /etc/lighttpd/studbench.conf
