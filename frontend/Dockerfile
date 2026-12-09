# Images épinglées par empreinte (Dependabot les met à jour).
FROM node:22-alpine@sha256:4e5e4d771c83a7427bf92fa7706b43a3bb0e0374ff2583319a4af2e46e05e694 AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

# nginx sans droits root (utilisateur 101), à l'écoute sur 8080.
FROM nginxinc/nginx-unprivileged:1.31-alpine@sha256:b5047b9b76845eac124358373c6852377c52e4b05834a47647e955dd91cb8f1e
# Correctifs Alpine parus après l'image de base (sinon Trivy bloque sur des failles corrigées).
USER root
RUN apk upgrade --no-cache
USER 101
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY securite.conf /etc/nginx/securite.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 8080
