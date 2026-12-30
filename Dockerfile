# syntax=docker/dockerfile:1
#
# One image with both parts of Quanta:
#   - the ASP.NET Core server on port 3000, with the API under /api
#   - the web app, which Next.js turns into plain files for that server to send. Node.js is only needed to build it.
# Data (SQLite database, login cookie keys) lives in /data.

# ---------- API ----------
FROM mcr.microsoft.com/dotnet/sdk:11.0 AS api-build
WORKDIR /src
COPY backend/ ./
# Shown in the admin panel; CI passes the date and commit.
ARG VERSION=dev
# Only this platform's speech libraries: with those of all platforms the image would be much larger.
# Without VERSION in the environment: .NET would take it for the version of a package, and that must not be a number with a
# zero in front, as the short name of a commit can be ("0640153").
RUN env -u VERSION dotnet publish src/NotesVault.Api -c Release -o /out /p:UseAppHost=false \
    --use-current-runtime --self-contained false \
    /p:InformationalVersion=$VERSION /p:IncludeSourceRevisionInInformationalVersion=false

# ---------- web ----------
FROM node:26-trixie-slim AS web-build
WORKDIR /src
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

# ---------- runtime ----------
FROM mcr.microsoft.com/dotnet/aspnet:11.0
WORKDIR /app
COPY --from=api-build /out ./
COPY --from=web-build /src/out ./wwwroot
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
    PORT=3000

# The entrypoint starts as root only to fix the owner of /data, then runs the server as "app", the
# unprivileged user that ships with the .NET images (setpriv comes from util-linux).
VOLUME ["/data"]
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD ["/entrypoint.sh", "health"]

ENTRYPOINT ["/entrypoint.sh"]
