# Images épinglées par empreinte (Dependabot les met à jour).
FROM node:22-alpine@sha256:2dcba0c1231f6aeb65339ab6c76a46f4c1e5f697de5a48243abdcbf50edbc498 AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

# nginx sans droits root (utilisateur 101), à l'écoute sur 8080.
FROM nginxinc/nginx-unprivileged:1.31-alpine@sha256:b5047b9b76845eac124358373c6852377c52e4b05834a47647e955dd91cb8f1e
# Correctifs Alpine parus après l'image de base (sinon Trivy bloque sur des failles corrigées).
USER 0
RUN apk upgrade --no-cache
USER 101
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY securite.conf /etc/nginx/securite.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 8080
