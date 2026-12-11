FROM node:24-alpine AS build
WORKDIR /app
# Baked into the static site at build time: the server origin (client-safe) and this site's public origin.
ARG PUBLIC_API_URL
ARG SITE_URL
ENV PUBLIC_API_URL=$PUBLIC_API_URL SITE_URL=$SITE_URL
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM nginxinc/nginx-unprivileged:alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 8080
