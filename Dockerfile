# syntax=docker/dockerfile:1@sha256:4edf897a3ffa55b89f906fc8cc78afdb3f1834cc9c7083565e611a8a7d5fe99e
ARG NODE_VERSION=18
ARG HTML_DIR=/usr/share/nginx/html
ARG REACT_APP_DESCOPE_BASE_URL="https://api.descope.com"
ARG REACT_APP_CONTENT_BASE_URL="https://static.descope.com/pages"
ARG REACT_APP_USE_ORIGIN_BASE_URL="false"
ARG REACT_APP_FAVICON_URL="https://imgs.descope.com/auth-hosting/favicon.svg"
ARG DESCOPE_PROJECT_ID=""
ARG DESCOPE_FLOW_ID=""
ARG BUILDPLATFORM
# the registry the caddy base comes from (a FROM expands only ARGs declared before the first FROM)
ARG ECHO_MIRROR=601853031418.dkr.ecr.us-east-1.amazonaws.com/echo

FROM --platform=${BUILDPLATFORM} node:${NODE_VERSION}-alpine AS builder
ENV NODE_ENV=production

WORKDIR /app
COPY ["package.json", "yarn.lock*", "./"]

RUN yarn install --production=false
COPY . .

RUN yarn build

# Step 2 Validate Caddyfile before copying to distroless
FROM alpine:latest AS validator
RUN apk add --no-cache caddy
COPY Caddyfile /etc/caddy/Caddyfile
RUN caddy validate --config /etc/caddy/Caddyfile && \
    caddy fmt --overwrite /etc/caddy/Caddyfile

# build the final image with the correct target architecture (dont specify target)
# Echo's FIPS caddy (OpenSSL 3.0 FIPS provider, CMVP #4985), the -mini variant: no shell, caddy on PATH, nonroot user.
# Pulled through the DevOps account's ECR pull-through cache (echo/ prefix, us-east-1), which CI is already logged into.
# Pinned by digest: Echo rebuilds the tag in place, Renovate moves the digest (and the tag when a new caddy ships).
FROM ${ECHO_MIRROR}/caddyserver-caddy-fips:2.11.9-mini@sha256:d3127a716fdfa13a16651fd3eef84d571f593309a86d255a3ab81a554e59413c AS production

ENV PORT=8080
ENV WWW_ROOT=/www
ENV XDG_DATA_HOME=/tmp
ENV XDG_CONFIG_HOME=/tmp
ENV XDG_CACHE_HOME=/tmp

WORKDIR ${WWW_ROOT}

COPY --from=builder --chown=1000:1000 /app/build ${WWW_ROOT}
COPY --from=builder --chown=1000:1000 /app/package.json ${WWW_ROOT}
ADD --chown=nonroot:nonroot Caddyfile /etc/caddy/Caddyfile
# numeric so Kubernetes can verify runAsNonRoot without a runAsUser
USER 65532
ENTRYPOINT ["caddy"]
CMD ["run", "--config", "/etc/caddy/Caddyfile"]
