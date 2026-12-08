# syntax=docker/dockerfile:1
# Studbench: the static app behind lighttpd on Alpine. Nothing is compiled: the image is the same
# files on every platform. Runs as uid 1000; the LDraw parts library and config.json live in /data.
FROM alpine:3.24
RUN apk add --no-cache lighttpd jq \
 && mkdir -p /data /usr/share/studbench /usr/share/doc/studbench \
 && chown 1000:1000 /data

COPY docker/lighttpd.conf /etc/lighttpd/studbench.conf
COPY docker/config.default.json /usr/share/studbench/config.default.json
COPY --chmod=755 docker/entrypoint.sh /usr/local/bin/studbench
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
