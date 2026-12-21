# Caddy 2.11.9 recompilé avec Go 1.27.5 et golang.org/x/net 0.64.0 : le binaire officiel embarque
# Go 1.27.3 et x/net 0.60.0, touchés par des failles corrigées depuis (aucune version de Caddy plus récente).
FROM golang:1.27.5-alpine@sha256:8a75a689dd0c842764e6df05ff6d8a06fd2c2824f3668352f747bef28e6b39fa AS compilation
# hadolint ignore=DL3018
RUN apk add --no-cache git
COPY --from=caddy:2.11.9-builder-alpine@sha256:9b3b78b3c3217d80a9c3b1ed0bef225f88a08b13b6ab49d2acb9c25236ce2d8b /usr/bin/xcaddy /usr/bin/xcaddy
RUN xcaddy build v2.11.9 --replace golang.org/x/net=golang.org/x/net@v0.64.0 --output /caddy

# Image Caddy officielle, avec les correctifs Alpine publiés depuis sa construction (OpenSSL, busybox…).
FROM caddy:2.11.9-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0
# hadolint ignore=DL3017
RUN apk upgrade --no-cache
COPY --from=compilation /caddy /usr/bin/caddy
