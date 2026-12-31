# Deployment

How to run Quanta on your own server. The short version is in the [README](../README.md#quick-start).

- [The image](#the-image)
- [SQLite](#sqlite)
- [First start: the admin account](#first-start-the-admin-account)
- [PostgreSQL](#postgresql)
- [Configuration](#configuration)
- [Using the repository's compose file](#using-the-repositorys-compose-file)
- [Automatic updates with Dokploy](#automatic-updates-with-dokploy)
- [Publishing to Docker Hub as well](#publishing-to-docker-hub-as-well)

## The image

Every push to `main` runs the tests, builds one image containing the API and the web server, smoke-tests it
against SQLite and PostgreSQL, and publishes it as `ghcr.io/cloudcodes-uk/quanta-vault:latest`
(plus a `sha-…` tag, and a version tag for `v*` git tags). The image is multi-arch: `linux/amd64` and `linux/arm64` (Raspberry Pi 4/5 with a 64-bit OS, Ampere/Graviton, Apple silicon); Docker pulls the right one.

> **Set up before 28 December 2026?** The project has moved, and the old image `ghcr.io/mostafa-elsaeed/notes-vault` gets no more updates.
> Change only the `image:` line to the address above, then run `docker compose pull && docker compose up -d`. The data stays where it is.

## SQLite

The simplest setup: one container, with the database in a folder on the server. Save this as
`docker-compose.yml` in an empty folder:

```yaml
services:
  notes-vault:
    image: ghcr.io/cloudcodes-uk/quanta-vault:latest
    container_name: notes-vault
    restart: unless-stopped
    ports:
      - "3000:3000"            # change the left side to use another port on the server, e.g. "3005:3000"
    environment:
      Database__Provider: Sqlite
      ConnectionStrings__Notes: Data Source=/data/notes.db
      Auth__AllowRegistration: "true"   # set to "false" once your accounts exist
      Auth__SecureCookie: "false"       # set to "true" when it is served over HTTPS
    volumes:
      - ./notes-data:/data     # notes.db and the login keys; back up this folder
```

```bash
docker compose up -d
curl http://localhost:3000/api/health     # {"status":"ok","database":"Sqlite"}
```

## First start: the admin account

On first start the server has no admin, so sign-ups are closed and it prints a one-time **setup token** in its log:

```bash
docker compose logs notes-vault | grep -A3 "setup token"
```

Open `http://<server>:3000`; it shows the setup page. Paste the token and choose the admin email and password
(to make an existing account the admin, enter that account's email and password instead). The token works once and
changes on every restart until setup is done. Then choose where your notes are: start with a new vault, or
[sync with another server](integrations.md#linked-servers) and bring everything over from there. The admin then finds **Server (admin)** in Settings: an overview
(users, vaults, notes, storage, database, version, uptime), user management (make admin, disable, reset
password, delete) and server settings such as opening or closing sign-ups.

On first start the container makes its `app` user (uid 1654) the
owner of `./notes-data`, so the folder may be a host path or a named volume.

## PostgreSQL

```yaml
services:
  notes-vault:
    image: ghcr.io/cloudcodes-uk/quanta-vault:latest
    container_name: notes-vault
    restart: unless-stopped
    ports:
      - "3000:3000"
    environment:
      Database__Provider: Postgres
      ConnectionStrings__Notes: Host=postgres;Database=notesvault;Username=notesvault;Password=change-me
      Auth__AllowRegistration: "true"
      Auth__SecureCookie: "false"
    volumes:
      - ./notes-data:/data     # login keys
    depends_on:
      postgres:
        condition: service_healthy

  postgres:
    image: postgres:17-alpine
    container_name: notes-vault-db
    restart: unless-stopped
    environment:
      POSTGRES_DB: notesvault
      POSTGRES_USER: notesvault
      POSTGRES_PASSWORD: change-me   # same password as in ConnectionStrings__Notes
    volumes:
      - ./postgres-data:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U notesvault -d notesvault"]
      interval: 5s
      retries: 20
```

The database tables are created and upgraded automatically when the container starts.

## Configuration

| Variable | Default | Description |
| --- | --- | --- |
| `Database__Provider` | `Sqlite` | `Sqlite` or `Postgres` |
| `ConnectionStrings__Notes` | `Data Source=/data/notes.db` | Connection string for the chosen provider |
| `Auth__AllowRegistration` | `true` | `false` stops new sign-ups |
| `Auth__SecureCookie` | `false` | `true` always marks the login cookie HTTPS-only. Quanta also does it by itself when the browser came with HTTPS, so this is for making sure |
| `Database__MigrateOnStartup` | `true` | Create and upgrade the database schema at startup |
| `GitHub__Enabled` | `true` | Default for the admin's "GitHub sync" switch |
| `Plugins__Enabled` | `true` | Default for the admin's "Community plugins" switch (installing plugins) |
| `Sharing__Enabled` | `true` | Default for the admin's "Public sharing" switch |
| `Clipper__Enabled` | `true` | Default for the admin's "Web clipper" switch |
| `Clipper__AllowPrivateAddresses` | `false` | Let users clip pages from the server's own network, such as a local wiki. Every user can then read web pages on that network |
| `Calendars__AllowPrivateAddresses` | `false` | Let users add calendars from the server's own network, such as a Nextcloud there, also with `http://`. Every user can then reach calendars on that network |
| `Calendars__Google__ClientId`, `Calendars__Google__ClientSecret` | | The registration with Google, for [changing its events](integrations.md#google-and-outlook-calendars). Instead of entering it in the admin panel |
| `Calendars__Microsoft__ClientId`, `Calendars__Microsoft__ClientSecret` | | The same for Outlook |
| `Calendars__Microsoft__Tenant` | `common` | Whose accounts may sign in, when the registration is only for one organization: its tenant ID |
| `Mcp__Enabled` | `true` | Default for the admin's "Connected AI apps" switch |
| `Features__Demo` | `false` | Default for the "Demo accounts" switch. `true` lets anyone who can open the server try it without an account |
| `Features__<name>` | `true` | Defaults for the other feature switches under *Server settings*: `Ai`, `Chat`, `Voice`, `HandwritingSearch`, `Live`, `History`, `Whiteboards`, `PdfInk`, `PdfExport`, `LockedFolders`, `Calendar`, `Calendars`, `Tasks`, `Reminders`, `Templates`, `Tables`, `Citing`, `Split`, `PullDown` |
| `Push__Contact` | the project's page | A `mailto:` or `https://` address that the services of the browser makers get with each reminder, to reach whoever runs the server |
| `Voice__Path` | `/data/voice` in the image | Where the speech models are kept |
| `Ai__Mode` | `personal` | Default for who provides the AI key: `shared` (one key for all), `personal` (each user's own) or `off` |

### Demo accounts

To let people try the app without signing up, set `DEMO_ACCOUNTS=true` in `.env` (or `Features__Demo: "true"` in your own compose file), or use
the switch under Settings → Server settings. The admin's switch counts more than the variable once it was used. Better do this on a server
of its own, not on the one with your notes.

The sign-in page then gets a button **Try the demo**. Every visitor gets an account of
their own with a vault of examples:

- It is deleted after 24 hours, with everything in it.
- It holds up to 20 MB and 500 files. There are at most 100 demos at a time; when full, one that was not used for an hour makes room.
- It cannot use AI, voice notes, the web clipper, sharing, plugins, connected apps or GitHub, so nobody can publish something or cost you money.
- It is never copied to linked servers.

To update: `docker compose pull && docker compose up -d`.

## Using the repository's compose file

The [`docker-compose.yml`](../docker-compose.yml) in this repository does the same, driven by a `.env` file.
Copy it and `.env.example` (renamed to `.env`) to your server, then:

```bash
docker compose up -d                       # SQLite, data in the notes-data volume
docker compose --profile postgres up -d    # PostgreSQL: first set DB_PROVIDER / DB_CONNECTION / POSTGRES_PASSWORD in .env
```

Inside the container one ASP.NET Core server listens on port 3000. It sends the web app, which Next.js built as plain files, and
answers `/api`. It runs as the unprivileged `app` user.

## Automatic updates with Dokploy

Every push is tested and published as an image, and then [Dokploy](https://dokploy.com) is told to deploy it:

| Branch | Image | Servers |
| --- | --- | --- |
| `dev` | `ghcr.io/cloudcodes-uk/quanta-vault:dev` | dev |
| `main` | `ghcr.io/cloudcodes-uk/quanta-vault:latest` | demo and production |

When a test fails, the servers stay as they are. A new version can change the database when it starts, so let Dokploy back up the
`/data` volume of the production server on a schedule.

For the dev server, create a **Compose** service in Dokploy:

1. Source: GitHub, this repository, branch `dev`, compose path `./docker-compose.dev.yml`.
2. Turn **Autodeploy** off. It would deploy at the push, minutes before the new image exists; GitHub tells Dokploy when it is ready.
3. Add a domain for the service `quanta-dev`, port `3000`, with HTTPS (sign-in needs it).

The demo and production servers are Compose services, too, with the `latest` image. Under `image:`, their compose file needs
`pull_policy: always`; without it, Dokploy starts the old image again. Turn Autodeploy off for them as well.

Then add these secrets to the repository on GitHub (Settings → Secrets and variables → Actions):

| Secret | Value |
| --- | --- |
| `DOKPLOY_URL` | Address of Dokploy, such as `https://dokploy.example.com`. GitHub must be able to reach it |
| `DOKPLOY_API_KEY` | From Dokploy → Settings → Profile → API keys. Limit it to this project; it needs access to every server below |
| `DOKPLOY_COMPOSE_ID` | The dev server: in the address of the Compose service in Dokploy, the part after `service=` (or after `/compose/`) |
| `DOKPLOY_DEMO_COMPOSE_ID` | The same for the demo server |
| `DOKPLOY_PRODUCTION_COMPOSE_ID` | The same for the production server |

Without its secret, a server is left out, with a warning in the run. The setup token for the first start is in the logs of the service. On the dev server, new
accounts are off; set `ALLOW_REGISTRATION=true` in the service's environment to allow them. Demo accounts are on here; `DEMO_ACCOUNTS=false` turns them off.

## Publishing to Docker Hub as well

Add two repository secrets under GitHub → Settings → Secrets and variables → Actions:

| Secret | Value |
| --- | --- |
| `DOCKERHUB_USERNAME` | Your Docker Hub username |
| `DOCKERHUB_TOKEN` | A Docker Hub personal access token with **Read, Write, Delete** scope (Delete is needed to update the description) |

From then on every build also pushes `<username>/quanta-vault` to Docker Hub with the same tags, and pushes to
`main` update the Docker Hub page from [`docker/DOCKERHUB.md`](../docker/DOCKERHUB.md). To use that image with
compose, set `NOTES_VAULT_IMAGE=<username>/quanta-vault:latest` in `.env`.
