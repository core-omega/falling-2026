FROM docker.io/library/nginx:1.30.8-alpine@sha256:8eb04fe3b385090e9aa02961f77398ad09b6bf33ab07f6669a5bb7acce22c0d3

ARG VERSION=1.0.0
LABEL org.opencontainers.image.title="Falling" \
      org.opencontainers.image.version="${VERSION}" \
      org.opencontainers.image.url="https://coreomega.io/falling"

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY dist/ /usr/share/nginx/html/falling/
