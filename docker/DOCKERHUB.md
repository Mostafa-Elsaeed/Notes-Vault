# Quanta

A self-hosted, multi-user note-taking app with an Obsidian-style interface: markdown notes with live preview,
`[[wikilinks]]`, backlinks, tags, an outline, search, a quick switcher, a command palette and version history.
Notes are stored in SQLite or PostgreSQL, and each user can have several vaults.

Users can sync a vault two ways with a GitHub repository (works with the Obsidian Git plugin), and admins
can link several Quanta servers so accounts, vaults and notes stay in step between them.

Source code, issues and full documentation: https://github.com/cloudcodes-uk/Quanta-Vault

## Tags

| Tag | Meaning |
| --- | --- |
| `latest` | Latest build of the `main` branch |
| `1.2.3` | A released version (from a `v1.2.3` git tag) |
| `sha-abc1234` | A build of one specific commit |

Images are multi-arch: `linux/amd64` and `linux/arm64` (Raspberry Pi 4/5 with a 64-bit OS, Ampere, Graviton).

## Quick start (SQLite)

```bash
docker run -d --name notes-vault -p 3000:3000 -v notes-data:/data __IMAGE__:latest
```

On first start the server prints a one-time setup token in its log (`docker logs notes-vault`). Open
`http://<server>:3000`, paste the token and create the admin account; the admin manages users and server
settings from **Settings → Server (admin)**. Everything (database and encryption keys) is kept in
the `/data` volume.

## Docker Compose

```yaml
services:
  notes-vault:
    image: __IMAGE__:latest
    restart: unless-stopped
    ports:
      - "3000:3000"
    environment:
      Database__Provider: Sqlite
      ConnectionStrings__Notes: Data Source=/data/notes.db
      Auth__AllowRegistration: "true"
      Auth__SecureCookie: "false"
    volumes:
      - notes-data:/data

volumes:
  notes-data:
```

### With PostgreSQL

```yaml
services:
  notes-vault:
    image: __IMAGE__:latest
    restart: unless-stopped
    ports:
      - "3000:3000"
    environment:
      Database__Provider: Postgres
      ConnectionStrings__Notes: Host=postgres;Database=notesvault;Username=notesvault;Password=change-me
    volumes:
      - notes-data:/data
    depends_on:
      postgres:
        condition: service_healthy

  postgres:
    image: postgres:17-alpine
    restart: unless-stopped
    environment:
      POSTGRES_DB: notesvault
      POSTGRES_USER: notesvault
      POSTGRES_PASSWORD: change-me
    volumes:
      - postgres-data:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U notesvault -d notesvault"]
      interval: 5s
      retries: 20

volumes:
  notes-data:
  postgres-data:
```

Change `change-me` in both places. The repository's `docker-compose.yml` and `.env.example` do the same
thing driven by a `.env` file.

## Configuration

| Variable | Default | Description |
| --- | --- | --- |
| `Database__Provider` | `Sqlite` | `Sqlite` or `Postgres` |
| `ConnectionStrings__Notes` | `Data Source=/data/notes.db` | Connection string for the chosen provider |
| `Auth__AllowRegistration` | `true` | Set to `false` after your accounts exist to stop new sign-ups |
| `Auth__SecureCookie` | `false` | Set to `true` when users reach the app over HTTPS |
| `Features__Landing` | `false` | Default for the "Landing page" switch. `true`: visitors first see a page about Quanta, not the sign-in page |
| `Features__Demo` | `false` | Default for the "Demo accounts" switch. `true` lets anyone who can open the server try it without an account |
| `Database__MigrateOnStartup` | `true` | Create and upgrade the database schema at startup |

The database schema is created and upgraded automatically when the container starts.

## Ports and volumes

| | |
| --- | --- |
| `3000/tcp` | Web interface and API |
| `/data` | SQLite database and data-protection keys. Keep it, or users are logged out and the SQLite data is lost. |

## Running behind a reverse proxy

Point your proxy (Nginx Proxy Manager, Traefik, Caddy, ...) at port `3000` of the container, terminate HTTPS
there, and set `Auth__SecureCookie=true`.

## Updating

```bash
docker compose pull && docker compose up -d
```

## Health check

`GET /api/health` returns `{"status":"ok","database":"Sqlite"}`. The image has a built-in `HEALTHCHECK` that
uses it.
