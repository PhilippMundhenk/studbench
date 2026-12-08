# syntax=docker/dockerfile:1
# Studbench: the static app behind lighttpd on Alpine, plus two CGI shell scripts for the parts
# library download (ADR 0002). Nothing is compiled: the image is the same files on every platform. Runs as uid 1000; the LDraw parts library and config.json live in /data.
FROM alpine:3.25
RUN apk add --no-cache lighttpd jq curl unzip \
 && mkdir -p /data /usr/share/studbench /usr/share/doc/studbench \
 && chown 1000:1000 /data

COPY docker/lighttpd.conf /etc/lighttpd/studbench.conf
COPY docker/config.default.json /usr/share/studbench/config.default.json
COPY --chmod=755 docker/entrypoint.sh /usr/local/bin/studbench
# the one server-side task: download the parts library on request (ADR 0002)
COPY --chmod=755 docker/ldraw-download.sh /usr/local/bin/studbench-ldraw-download
COPY --chmod=755 docker/ldraw-index.sh /usr/local/bin/studbench-ldraw-index
COPY --chmod=755 docker/api/ /usr/libexec/studbench/api/
COPY docker/pin-lib.sh /usr/libexec/studbench/pin-lib.sh
COPY LICENSE public/vendor/three/LICENSE /usr/share/doc/studbench/
COPY public/ /srv/studbench/

# the version the start message reports; the release workflow sets it
ARG VERSION=dev
ENV STUDBENCH_VERSION=$VERSION \
    STUDBENCH_DATA=/data \
    PORT=8080

VOLUME ["/data"]
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -q -O /dev/null "http://127.0.0.1:${PORT}/health" || exit 1
USER 1000:1000
ENTRYPOINT ["/usr/local/bin/studbench"]
