# Monitoring contract

[Scrape configuration](vmagent.yml) describes an external monitoring environment. The application Compose files do not provision the collector, exporters, storage, rule evaluator or dashboards. Connect the services to a trusted network and adapt host names to that network.

| Job | Target | Data |
| --- | --- | --- |
| trackly_backend | backend:8080/metrics | Axum HTTP, database, authentication and track operations |
| trackly_frontend | frontend:2019/metrics | Caddy process and HTTP activity |
| trackly_postgres | postgres_exporter:9187/metrics | PostgreSQL exporter |
| node_exporter | node-exporter:9100/metrics | Host resource usage |

The write destination in the configuration is `http://victoriametrics:8428/api/v1/write`. Configure that destination on the collector according to its deployment. Restrict access to metrics and administrative interfaces. Port 2019 is the Caddy administration endpoint. Development Compose publishes it on 127.0.0.1 only. Keep the container network private.

Load [recording rules](recording_rules.yml) and [alerts](alerts.yml) in a compatible external evaluator. Review their labels, time windows and thresholds against current samples before enabling notifications. Configure a compatible data source when importing the [frontend](dashboards/caddy-frontend.json), [technical](dashboards/technical-metrics.json) and [product](dashboards/product-metrics.json) dashboards.

Check each target from the collector network, confirm `up` and inspect a recent sample before interpreting blank panels. The backend [HTTP instrumentation](../backend/src/metrics/http.rs) records whether a session header is present. Avoid exposing raw session identifiers, provider responses, URLs with coordinates or credentials in logs. See [operations](../docs/specs/operations.md) for application checks.
