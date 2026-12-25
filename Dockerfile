# syntax=docker/dockerfile:1
# Studbench: the static app behind lighttpd on Alpine. Nothing is compiled: the image is the same
# files on every platform. Runs as uid 1000.
#   home (default, the last stage): plus two CGI shell scripts for the parts library download (ADR 0002),
#     the shared model folder (ADR 0004) and the kids PIN (ADR 0005); config.json and the library live in /data
#   service (--target service, published as the -service tag): the public stateless service (ADR 0006);
#     no CGI, no write endpoint, nothing written at run time (works with --read-only), the library comes
#     from a volume that studbench-ldraw filled outside the running service
#   mcp (--target mcp, published as the -mcp tag): the MCP server for AI clients (#147, docs/MCP.md)
FROM alpine:3.25 AS base
RUN apk add --no-cache lighttpd jq curl unzip \
 && mkdir -p /data /usr/share/studbench /usr/share/doc/studbench \
 && chown 1000:1000 /data
COPY LICENSE public/vendor/three/LICENSE /usr/share/doc/studbench/
COPY public/ /srv/studbench/
# the version the start message reports; the release workflow sets it
ARG VERSION=dev
ENV STUDBENCH_VERSION=$VERSION \
    PORT=8080
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -q -O /dev/null "http://127.0.0.1:${PORT}/health" || exit 1
USER 1000:1000

FROM base AS service
USER root
# /data/ldraw is where the operator's library volume is mounted (read-only); the folder is owned by 1000
# so that a new named volume starts with the right owner for the one-shot studbench-ldraw
RUN mkdir -p /data/ldraw && chown 1000:1000 /data/ldraw
COPY docker/lighttpd-service.conf /etc/lighttpd/studbench.conf
COPY --chmod=755 docker/entrypoint-service.sh /usr/local/bin/studbench
COPY --chmod=755 tools/studbench-ldraw.sh /usr/local/bin/studbench-ldraw
COPY --chmod=755 docker/ldraw-index.sh /usr/local/bin/studbench-ldraw-index
ENV STUDBENCH_MODE=service \
    STUDBENCH_DATA=/data
USER 1000:1000
ENTRYPOINT ["/usr/local/bin/studbench"]

# mcp (--target mcp, published as the -mcp tag, #147): the MCP server for AI clients, Node with headless
# Chromium (Playwright's) for pictures and PDF instructions. It uses the app's own modules and works on the
# same /data as the home image (models and the parts library). Not the default target: the home image
# above stays the small static one.
FROM node:26-bookworm-slim AS mcp
ENV PLAYWRIGHT_BROWSERS_PATH=/opt/ms-playwright \
    NODE_ENV=production
WORKDIR /opt/studbench
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund \
 && npx playwright-core install --with-deps --only-shell chromium \
 && npm cache clean --force \
 && rm -rf /var/lib/apt/lists/* \
 && mkdir -p /data && chown 1000:1000 /data
COPY LICENSE /usr/share/doc/studbench/
COPY public/ /opt/studbench/public/
COPY tools/mcp/ /opt/studbench/tools/mcp/
COPY tools/studbench-mcp.js /opt/studbench/tools/
ARG VERSION=dev
ENV STUDBENCH_VERSION=$VERSION \
    STUDBENCH_DATA=/data \
    STUDBENCH_MCP_TRANSPORT=http \
    STUDBENCH_MCP_HOST=0.0.0.0
EXPOSE 8090
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.STUDBENCH_MCP_PORT||8090)+'/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
VOLUME ["/data"]
USER 1000:1000
ENTRYPOINT ["node", "/opt/studbench/tools/studbench-mcp.js"]

FROM base AS home
USER root
COPY docker/lighttpd.conf /etc/lighttpd/studbench.conf
COPY docker/config.default.json /usr/share/studbench/config.default.json
COPY --chmod=755 docker/entrypoint.sh /usr/local/bin/studbench
# the one server-side task: download the parts library on request (ADR 0002)
COPY --chmod=755 docker/ldraw-download.sh /usr/local/bin/studbench-ldraw-download
COPY --chmod=755 docker/ldraw-index.sh /usr/local/bin/studbench-ldraw-index
COPY --chmod=755 docker/api/ /usr/libexec/studbench/api/
COPY docker/pin-lib.sh /usr/libexec/studbench/pin-lib.sh
COPY docker/studstash-lib.sh /usr/libexec/studbench/studstash-lib.sh
ENV STUDBENCH_DATA=/data
VOLUME ["/data"]
USER 1000:1000
ENTRYPOINT ["/usr/local/bin/studbench"]
