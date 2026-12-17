# Build stage
# Digest-pinned: integration_docker builds on the shared ECS pool, whose
# docker daemon image store persists across jobs — a co-resident job can
# retag a mutable base tag with a poisoned image, but a digest cannot be
# moved by `docker tag`. Sync the new digest to GHCR before updating both stages.
# ratchet:docker.io/library/node:22-slim
FROM ghcr.io/qwenlm/qwen-code-mirror/node@sha256:83f487e0a63425e5b4d146fb5e5be574bcbe1b7b843d3ebafdd95eaf7767a7e5 AS builder

# Optional apt mirror for the layer below. Empty keeps deb.debian.org, which is
# what release builds and local sandbox builds use; the E2E leg passes a
# regional mirror only on hosts where its probe found the default CDN path to be
# far slower (#16214).
ARG APT_MIRROR=

# Install build dependencies on the direct path graded by apt-mirror-probe.sh
# (clearing build-time proxy vars so apt never detours through an egress proxy).
RUN set -e; \
  unset http_proxy https_proxy HTTP_PROXY HTTPS_PROXY all_proxy ALL_PROXY; \
  if [ -n "${APT_MIRROR}" ]; then \
    for sources in /etc/apt/sources.list /etc/apt/sources.list.d/debian.sources; do \
      if [ -f "${sources}" ]; then sed -i "s|deb.debian.org|${APT_MIRROR}|g" "${sources}"; fi; \
    done; \
  fi; \
  apt-get update && apt-get install -y --no-install-recommends \
  python3 \
  make \
  g++ \
  gcc \
  cmake \
  ninja-build \
  pkg-config \
  gdb \
  git \
  && apt-get clean \
  && rm -rf /var/lib/apt/lists/*

# Set up npm global package folder
RUN mkdir -p /usr/local/share/npm-global
ENV NPM_CONFIG_PREFIX=/usr/local/share/npm-global
ENV PATH=$PATH:/usr/local/share/npm-global/bin

# Copy source code
COPY . /home/node/app
WORKDIR /home/node/app

# Optional build-time npm/corepack registry mirrors. Empty keeps the repo .npmrc
# default (https://registry.npmjs.org); declared as ARG (never ENV) so mirrors
# cannot leak into the published runtime image.
ARG NPM_CONFIG_REGISTRY=
ARG COREPACK_NPM_REGISTRY=

# Install dependencies, build workspaces, bundle into a single distributable, and pack.
# QWEN_SKIP_PREPARE=1 stops the install's prepare script from building and bundling —
# the explicit build and bundle steps below already do that.
# Corepack and pnpm mirrors are handled independently:
# - COREPACK_NPM_REGISTRY only governs corepack's download of pnpm itself; warming
#   `corepack pnpm --version` falls back without duplicating the package install.
# - pnpm 11 gives project .npmrc precedence over NPM_CONFIG_REGISTRY, so a mirror
#   override must be passed via --config.registry. Fall back to the default registry
#   (inheriting any build-time HTTP(S)_PROXY) only on registry/network fetch errors,
#   never on postinstall/lifecycle or lockfile failures.
RUN set -e; \
  if [ -n "${COREPACK_NPM_REGISTRY}" ]; then \
    if ! corepack pnpm --version >/dev/null 2>&1; then \
      echo "Warning: corepack via configured mirror failed; falling back to default registry" >&2; \
      unset COREPACK_NPM_REGISTRY; \
      corepack pnpm --version >/dev/null; \
    fi; \
  fi; \
  if [ -n "${NPM_CONFIG_REGISTRY}" ]; then \
    install_log="$(mktemp)"; \
    install_rc=0; \
    QWEN_SKIP_PREPARE=1 corepack pnpm --config.registry="${NPM_CONFIG_REGISTRY}" install --frozen-lockfile --reporter=append-only >"${install_log}" 2>&1 || install_rc=$?; \
    if [ "${install_rc}" -ne 0 ]; then \
      cat "${install_log}" >&2; \
      if ! grep -Eq 'ELIFECYCLE|ERR_PNPM_RECURSIVE_RUN_FIRST_FAIL|ERR_PNPM_OUTDATED_LOCKFILE' "${install_log}" && \
         grep -Eq 'ERR_PNPM_(META_FETCH_FAIL|FETCH_[0-9]+|TARBALL_INTEGRITY|NO_MATCHING_VERSION)|ETIMEDOUT|ECONNRESET|ECONNREFUSED|EAI_AGAIN|ENOTFOUND|EPIPE|EPROTO|socket hang up|FetchError|error \(23\)|HTTP status 5[0-9]{2}' "${install_log}"; then \
        rm -f "${install_log}"; \
        echo "Warning: pnpm install via configured registry mirror failed; falling back to default registry" >&2; \
        env -u NPM_CONFIG_REGISTRY -u npm_config_registry -u COREPACK_NPM_REGISTRY \
          QWEN_SKIP_PREPARE=1 corepack pnpm install --frozen-lockfile --reporter=append-only; \
      else \
        rm -f "${install_log}"; \
        exit "${install_rc}"; \
      fi; \
    else \
      cat "${install_log}"; \
      rm -f "${install_log}"; \
    fi; \
  else \
    QWEN_SKIP_PREPARE=1 corepack pnpm install --frozen-lockfile --reporter=append-only; \
  fi; \
  unset NPM_CONFIG_REGISTRY npm_config_registry COREPACK_NPM_REGISTRY; \
  npm run build; \
  npm run bundle; \
  npm run prepare:package; \
  cd dist; \
  dist_dir="$(pwd)"; \
  npm pack; \
  native_arch="$(node -p "process.arch")"; \
  (cd "../dist-native/linux-${native_arch}" && npm pack --pack-destination "${dist_dir}")

# Runtime stage
# Digest-pinned for the same reason as the builder stage above.
# ratchet:docker.io/library/node:22-slim
FROM ghcr.io/qwenlm/qwen-code-mirror/node@sha256:83f487e0a63425e5b4d146fb5e5be574bcbe1b7b843d3ebafdd95eaf7767a7e5

# Same optional override as the builder stage: a stage cannot inherit an ARG
# declared before its own FROM.
ARG APT_MIRROR=

ARG QWEN_REF="v0.30.6-no-telemetry"
ARG REPO_URL="https://github.com/undici77/qwen-code-no-telemetry"

ENV QWEN_REF=${QWEN_REF}

# Install runtime dependencies on the direct path graded by apt-mirror-probe.sh.
RUN set -e; \
  unset http_proxy https_proxy HTTP_PROXY HTTPS_PROXY all_proxy ALL_PROXY; \
  if [ -n "${APT_MIRROR}" ]; then \
    for sources in /etc/apt/sources.list /etc/apt/sources.list.d/debian.sources; do \
      if [ -f "${sources}" ]; then sed -i "s|deb.debian.org|${APT_MIRROR}|g" "${sources}"; fi; \
    done; \
  fi; \
  apt-get update && apt-get install -y --no-install-recommends \
    python3 \
    man-db \
    curl \
    dnsutils \
    less \
    jq \
    bc \
    gh \
    git \
    unzip \
    rsync \
    ripgrep \
    procps \
    psmisc \
    lsof \
    socat \
    ca-certificates \
    fonts-dejavu-core \
    && apt-get clean \
    && rm -rf /var/lib/apt/lists/*

# Set up npm global package folder
RUN mkdir -p /usr/local/share/npm-global
ENV NPM_CONFIG_PREFIX=/usr/local/share/npm-global
ENV PATH=$PATH:/usr/local/share/npm-global/bin

# Build and install qwen-code directly from GitHub.
# patch-package (required by the package's postinstall script, e.g. for
# ink+7.1.1.patch) must be on PATH before the global install, since the
# postinstall runs in a fresh context where node_modules/.bin isn't on PATH.
RUN cd /tmp \
    && npm install -g patch-package --no-audit --no-fund \
    && npm pack "${REPO_URL}#${QWEN_REF}" \
    && npm install -g /tmp/qwen-code-*.tgz \
    && npm cache clean --force \
    && rm -f /tmp/qwen-code-*.tgz

# Create default settings.json for LM Studio
RUN mkdir -p /root/.qwen && cat > /root/.qwen/settings.json << 'SETTINGS'
{
  "general": {
    "enableAutoUpdate": false
  },
  "modelProviders": {
    "openai": [
    {
        "id": "qwen/qwen3-coder-30b",
        "name": "qwen/qwen3-coder-30b",
        "baseUrl": "http://host.docker.internal:1234/v1",
        "description": "Qwen3-Coder-30b via LM STUDIO",
        "envKey": "DASHSCOPE_API_KEY",
        "generationConfig": {
          "timeout": 600000,
          "maxRetries": 3,
          "extra_body": {
            "stream": true
          }
        }
      },
      {
        "id": "qwen/qwen3-coder-next",
        "name": "qwen/qwen3-coder-next",
        "baseUrl": "http://host.docker.internal:1234/v1",
        "description": "Qwen3-Coder-Next via LM STUDIO",
        "envKey": "DASHSCOPE_API_KEY",
        "generationConfig": {
          "timeout": 600000,
          "maxRetries": 3,
          "extra_body": {
            "stream": true
          }
        }
      }
    ]
  },
  "env": {
    "DASHSCOPE_API_KEY": "none"
  },
  "security": {
    "auth": {
      "selectedType": "openai"
    }
  },
  "model": {
    "name": "qwen/qwen3-coder-30b"
  },
  "$version": 3
}
SETTINGS

CMD ["qwen"]
