# syntax=docker/dockerfile:1
#
# One image with both parts of Notes Vault:
#   - the ASP.NET Core API, listening only inside the container on 127.0.0.1:5213
#   - the Next.js server on port 3000, which serves the UI and proxies /api to the API
# Data (SQLite database, login cookie keys) lives in /data.

# ---------- API ----------
FROM mcr.microsoft.com/dotnet/sdk:11.0 AS api-build
WORKDIR /src
COPY backend/ ./
# Shown in the admin panel; CI passes the date and commit.
ARG VERSION=dev
# Only this platform's speech libraries: with those of all platforms the image would be much larger.
RUN dotnet publish src/NotesVault.Api -c Release -o /out /p:UseAppHost=false \
    --use-current-runtime --self-contained false \
    /p:InformationalVersion=$VERSION /p:IncludeSourceRevisionInInformationalVersion=false

# ---------- web ----------
FROM node:26-trixie-slim AS web-build
WORKDIR /src
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
# Rewrites are baked in at build time: point /api at the API inside the container.
ENV BACKEND_URL=http://127.0.0.1:5213 \
    NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM node:26-trixie-slim AS node-runtime

# ---------- runtime ----------
FROM mcr.microsoft.com/dotnet/aspnet:11.0
# Node.js 26 links against libatomic, which the .NET base image does not ship.
RUN apt-get update \
    && apt-get install -y --no-install-recommends libatomic1 util-linux \
    && rm -rf /var/lib/apt/lists/*
COPY --from=node-runtime /usr/local/bin/node /usr/local/bin/node

WORKDIR /app
COPY --from=api-build /out ./api
COPY --from=web-build /src/.next/standalone ./web
COPY --from=web-build /src/.next/static ./web/.next/static
COPY --from=web-build /src/public ./web/public
COPY docker/entrypoint.sh /entrypoint.sh

RUN chmod +x /entrypoint.sh \
    && mkdir -p /data \
    && chown -R app:app /data

ENV ASPNETCORE_ENVIRONMENT=Production \
    Database__Provider=Sqlite \
    ConnectionStrings__Notes="Data Source=/data/notes.db" \
    DataProtection__KeysPath=/data/keys \
    Voice__Path=/data/voice \
    Auth__AllowRegistration=true \
    NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000

# The entrypoint starts as root only to fix the owner of /data, then runs both servers as "app", the
# unprivileged user that ships with the .NET images (setpriv comes from util-linux).
VOLUME ["/data"]
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["/entrypoint.sh"]
