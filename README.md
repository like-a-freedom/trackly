# Trackly

Plan a route on a map, inspect a GPS recording, or share a track from your own server.

[![Release](https://img.shields.io/github/v/release/like-a-freedom/trackly?label=release&logo=github&labelColor=17283d&color=245bd7)](https://github.com/like-a-freedom/trackly/releases/latest)
[![CI on master](https://img.shields.io/github/actions/workflow/status/like-a-freedom/trackly/ci.yaml?branch=master&label=CI&logo=githubactions&logoColor=white&labelColor=17283d)](https://github.com/like-a-freedom/trackly/actions/workflows/ci.yaml)
[![Code coverage on master](https://codecov.io/gh/like-a-freedom/trackly/branch/master/graph/badge.svg)](https://app.codecov.io/gh/like-a-freedom/trackly)
[![Docker Compose](https://img.shields.io/badge/Docker-Compose-245bd7?logo=docker&logoColor=white&labelColor=17283d)](docs/specs/operations.md)
[![License: MIT](https://img.shields.io/badge/license-MIT-15703e?labelColor=17283d)](LICENSE)

[Local setup](#local-setup) · [First route](#first-route) · [Server setup](docs/specs/operations.md) · [Upgrade guide](docs/specs/releases.md) · [Documentation](#documentation)

![A trail run above Lake Bled. The map shows the point at 685 m on the elevation profile.](.github/assets/trail-run.png)

<a href=".github/assets/trail-search.png"><img src=".github/assets/trail-search.png" width="32%" alt="Search for a trail by name"></a>
<a href=".github/assets/trail-filters.png"><img src=".github/assets/trail-filters.png" width="32%" alt="Filter runs by elevation gain from 140 to 350 m"></a>
<a href=".github/assets/trail-ridge.png"><img src=".github/assets/trail-ridge.png" width="32%" alt="Edit route points with the Running profile"></a>

*Select a thumbnail to enlarge it. These examples use sample tracks near Lake Bled. Map © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright).*

## What can I do with Trackly?

| Task | How it works |
| --- | --- |
| Plan a route | Place points on the map. Follow roads and trails or draw straight lines. |
| Import a recording | Select a GPX or KML file. Trackly checks for an identical file before it saves the track. |
| Inspect a climb | Select a point on the elevation profile to locate it on the map. |
| Find a track | Search by name or filter runs by distance and elevation gain. |
| Share a route | Copy the link to a public track. Only the owner can open a private track. |
| Export a track | Download a GPX, KML or GeoJSON file. |

## Local setup

> [!WARNING]
> Use these commands only for a new local database. The development stack exposes ports on the host.
> Production requires explicit database migrations. Read the [upgrade guide](docs/specs/releases.md) before you replace containers or change database settings.

You need Git, Docker with Compose, OpenSSL and an internet connection. The build downloads road data.
Check that ports 90, 444, 2019, 5432 and 8080 are free.

Use Bash on a trusted machine. On ARM hosts, Docker must support `linux/amd64` for the database.

```bash
(
  set -euC
  git clone https://github.com/like-a-freedom/trackly.git
  cd trackly
  test ! -e db_data
  umask 077
  password=$(openssl rand -hex 24)
  cat > .env <<EOF
POSTGRES_USER=trackly
POSTGRES_DB=trackly
POSTGRES_PASSWORD=$password
SITE_URL=http://localhost:90
EOF

  TRACKLY_INIT_DB=true docker compose -f docker-compose.dev.yaml up -d --wait db
  docker compose -f docker-compose.dev.yaml up -d --build --wait
)
```

Open [Trackly](http://localhost:90). Select **Create route** or **Upload file**.

Run these commands from the `trackly` directory. The database stays in `./db_data` when you stop the containers.

| Task | Command |
| --- | --- |
| Stop | `docker compose -f docker-compose.dev.yaml down` |
| Start again | `docker compose -f docker-compose.dev.yaml up -d --wait` |
| Check the API through Caddy | `bash .github/scripts/check-frontend-api.sh http://localhost:90` (requires curl and jq) |

## First route

1. Select **Create route**.
2. Click the map to place the first point.
3. Select an activity if you want to change the routing profile.
4. Click a second point. In **Auto** mode, Trackly calculates the route in your browser.
5. Use the suggested name or enter your own.
6. Select **Save**.

| Shortcut | Action |
| --- | --- |
| `A` / `D` | Follow roads / draw straight lines |
| `Shift` + click | Draw one straight section |
| `I` / `E` | Show details / elevation |
| `Ctrl` + `S` or `⌘` + `S` | Save the track |

Outside the built-in map area, your browser requests OpenStreetMap road data from Overpass.
These requests can reveal the area of your route. See [routing and privacy](docs/adr/0050-browser-road-graphs.md).

## Accounts

Guests can manage their tracks in the same browser. The development stack uses guest access.

On your server, you can enable Google, one custom OpenID Connect (OIDC) provider, or both.
Each provider has separate accounts, even when email addresses match.
To find your tracks, use the same provider you used to save them.

<details>
<summary>Connect an OpenID Connect provider</summary>

Register `https://<trackly-host>/auth/oidc/callback` with your provider.
Set `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` and `OIDC_REDIRECT_URI` on the backend.
Use `OIDC_DISPLAY_NAME` for the button label. All backend instances must use the same `JWT_SECRET`.
Keep your Google settings to offer both options.

See [provider requirements and a Rauthy example](docs/specs/auth.md) and [OIDC upgrades and rollback](docs/specs/releases.md#обновление-с-поддержкой-собственного-oidc).

</details>

## Troubleshooting

| Symptom | First check |
| --- | --- |
| The map opens but tracks do not load | Open [feature flags](http://localhost:90/api/feature-flags). Expect JSON. If you see a 404, check that Caddy keeps the `/api` prefix. |
| The database refuses to start | Check the [database mount and cluster ID](docs/specs/releases.md). Keep the existing data directory. |
| Auto cannot find a route | Check your connection. Select **Draw straight** to continue without road data. |
| The provider does not open | Retry in the same dialog. Press Escape to cancel the request. |
| An action fails | Expand **Technical details** if available. Copy the error reference for the operator. |

## Documentation

Trackly uses Vue and Leaflet for the map. Rust and WebAssembly calculate routes in the browser.
The Rust server uses Axum and stores tracks in PostgreSQL with PostGIS.
The [coverage report](https://app.codecov.io/gh/like-a-freedom/trackly) combines Rust and Vue tests on `master`. It excludes separate PostGIS and browser tests.

| For | Guides |
| --- | --- |
| Track owners | [Map and account](docs/specs/interface.md) · [Editor and shortcuts](docs/specs/editor.md) · [Track data and permissions](docs/specs/tracks.md) |
| Operators | [Installation and checks](docs/specs/operations.md) · [Upgrades and rollback](docs/specs/releases.md) · [Monitoring](observability/README.md) |
| API clients | [Tracks](docs/api/track-detail.openapi.yaml) · [Authentication](docs/api/auth.openapi.yaml) · [Health and settings](docs/api/operations.openapi.yaml) |
| Contributors | [Project instructions](AGENTS.md) · [Backend instructions](backend/AGENTS.md) · [Architecture decisions](docs/adr/) · [Backlog](BACKLOG.md) |
| Designers | [Product](PRODUCT.md) · [Design system](DESIGN.md) |

## License and map data

The [MIT license](LICENSE) covers the Trackly code.
OpenStreetMap data has separate [license and attribution requirements](frontend/public/graphs/README.md).
