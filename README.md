# Trackly

Trackly stores GPS tracks and lets people draw, import, inspect and share routes on a map. The application uses Vue, Leaflet, Rust with Axum, and PostgreSQL with PostGIS. Guests can work in their current browser. Sign-in supports Google, one custom OpenID Connect provider, or both.

**Upgrading an existing deployment?** Check the [database mount, proxy, release manifest and rollback procedure](docs/specs/releases.md) before recreating any container. Production Compose requires explicit migrations. See [first installation](docs/specs/operations.md) for a new database.

## Sign-in

Guests can use Trackly without an identity provider. With one provider, **Sign in** opens it directly. With two, choose the account you used to save your tracks. Google and custom OIDC accounts keep separate tracks even if the email addresses match.

To add a provider, register `https://<trackly-host>/auth/oidc/callback` and set `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` and `OIDC_REDIRECT_URI` on the backend. Set `OIDC_DISPLAY_NAME` for the button. Keep the existing Google configuration and shared `JWT_SECRET` to offer both. See [provider requirements and a Rauthy example](docs/specs/auth.md) and [migration and rollback](docs/specs/releases.md#обновление-с-поддержкой-собственного-oidc).

If a provider fails to open, retry in the same dialog or choose another account. Escape cancels a pending sign-in request. Other errors appear beside the affected action. When available, expand **Technical details** to copy the error reference.

## Specifications

| Topic | Source |
| --- | --- |
| Product and visual language | [Product](PRODUCT.md) · [Design system](DESIGN.md) |
| Map, filters, import, viewer, account and accessibility | [Interface](docs/specs/interface.md) |
| Drawing, routing, hotkeys, drafts and saving | [Editor](docs/specs/editor.md) · [Road graph preparation and attribution](frontend/public/graphs/README.md) |
| Permissions, import, duplication, measurements and export | [Tracks](docs/specs/tracks.md) · [Detail and categories OpenAPI](docs/api/track-detail.openapi.yaml) |
| Google and custom OIDC, migration and session rotation | [Authentication](docs/specs/auth.md) · [Login and renewal OpenAPI](docs/api/auth.openapi.yaml) |
| Breaking changes, Caddy upgrade and rollback | [Release guide](docs/specs/releases.md) |
| Setup, verification and deployment | [Operations](docs/specs/operations.md) · [Readiness and flags OpenAPI](docs/api/operations.openapi.yaml) · [Monitoring](observability/README.md) |

Use [AGENTS.md](AGENTS.md) and [backend instructions](backend/AGENTS.md) for development. [ADRs](docs/adr/) record why decisions changed. [Backlog](BACKLOG.md) holds open work. See the [license](LICENSE) and retain the separate OpenStreetMap attribution for routing data.
