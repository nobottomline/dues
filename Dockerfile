# syntax=docker/dockerfile:1.7
# The build runs natively on the builder's architecture (avoiding QEMU for
# npm ci, Vite, Brotli compression, and esbuild): the web and JS bundles are
# platform-independent, and better-sqlite3 ships N-API prebuilds for every
# target platform inside its package.
FROM --platform=$BUILDPLATFORM node:26-bookworm-slim AS build
WORKDIR /src
COPY package.json package-lock.json ./
# No package needs its install script: better-sqlite3 ships prebuilds and
# esbuild finds its binary in its platform package.
RUN npm ci --ignore-scripts
COPY . .
# The commit the image is built from (.git stays out of the context), so
# the build id names it; see vite.config.ts and server/version.ts. The
# release workflow also passes its tag (v1.2.3), so Settings → About links
# the source of exactly this release.
ARG DUES_BUILD_ID=""
ARG DUES_RELEASE_TAG=""
# Arch-independent web build: shared once across target architectures.
RUN npm run build:web
# The image runs on one platform (glibc, Debian): only its SQLite prebuild
# goes in. The PDF fonts are fetched once per builder, not on every build.
# Source maps are dropped: the image does not start Node with
# --enable-source-maps.
ARG TARGETARCH
RUN --mount=type=cache,target=/src/.cache/pdf-fonts \
    case "$TARGETARCH" in \
      amd64) export DUES_PREBUILD_TARGET=linux-x64 ;; \
      arm64) export DUES_PREBUILD_TARGET=linux-arm64 ;; \
      *) echo "Unsupported TARGETARCH: $TARGETARCH" >&2; exit 1 ;; \
    esac && \
    npm run build:server && \
    find dist -name '*.map' -delete

# The newest Node LTS line (even majors only), the one production and the
# browser tests in CI run; package.json still allows Node 24 for bare installs.
FROM node:26-bookworm-slim AS runtime
ENV NODE_ENV=production \
    DUES_HOST=0.0.0.0 \
    DUES_PORT=8790 \
    DUES_DATA_DIR=/data
WORKDIR /app
COPY --from=build /src/dist ./
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME ["/data"]
EXPOSE 8790
HEALTHCHECK --interval=30s --timeout=3s --start-period=15s \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.DUES_PORT||8790)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server/index.mjs"]
