# Architecture audit follow-up — 2026-11-27

This record updates the disposition of the findings in the [October audit](architecture-audit-2026-10-20.md). The older report is a historical snapshot; its verification results and remaining-findings table are not the current status.

| Finding | Disposition |
| --- | --- |
| R1 OAuth state | Bound to a one-time database-backed flow and browser cookie; see the OAuth integration tests. Real Google consent and token exchange were not exercised. |
| R2 database integration | CI runs the ignored database-backed suite against a migrated PostGIS service. |
| R3 type checking | Partially addressed: callback and Leaflet integration boundaries are checked. Several large components still use `@ts-nocheck`; removing it is a substantial separate type migration. |
| R4 proxy address | Socket peer is the default; explicit proxy trust and its deployment constraints are documented in [ADR 0044](../adr/0044-explicit-proxy-trust.md). |
| R5 E2E CI | Every pull request runs a browser smoke subset; the `run-e2e` label selects the complete suite. |
| R6 drafts | Existing server drafts and publish API are retained as an explicit compatibility surface under [ADR 0042](../adr/0042-preserve-server-drafts.md). |
| R7 session ownership | List filters and visibility changes reject the previous anonymous session when a track has an account owner; existing ownership fields are retained. |
| R8 and R10 large modules | Maintainability risks remain. Further splitting should follow a concrete change or boundary rather than file length alone. |
| R9 auth HTTP boundary | The shared `http-instance.ts` obtains and refreshes a token through the auth store. Auth bootstrap, refresh, migration and profile operations use direct `fetch` from that store's dependencies; routing those calls through the same instance would create a token-refresh dependency cycle. |
| R11 and R12 backend layering | Specialized POI deduplication uses parameterized SQL; pool-handle consistency is a maintainability concern, not a current behavior gap. |
| R13 unused toolbar | Retained as a reference by ADR 0034 and ADR 0041; it is not a wired product feature. |

The last isolated browser suite before this follow-up passed 230 tests. The current follow-up additionally verified frontend unit tests and build, backend tests including migrated PostGIS, and proxy and CI configuration tests. A real Google login, physical Safari/VoiceOver acceptance, and a hosted CI run were not performed.
