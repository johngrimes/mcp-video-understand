# syntax=docker/dockerfile:1

# ---- build: bundle the server into one file ----
FROM oven/bun:1.3 AS build
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY tsconfig.json ./
COPY src ./src
RUN bun build src/main.ts --target=bun --minify --outfile dist/main.js

# ---- runtime: the bundle only, no node_modules ----
FROM oven/bun:1.3-slim
LABEL org.opencontainers.image.licenses="MIT"
WORKDIR /app
COPY LICENSE ./
COPY --from=build /app/dist/main.js ./main.js
USER bun
ENV PORT=3000
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD bun -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["bun", "main.js"]
