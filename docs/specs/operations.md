# Сборка, запуск и проверка

## Локальная среда

Проверьте занятые порты и существующие контейнеры. Для уже работающего стенда второй запуск не нужен. Сервисы из [dev Compose](../../docker-compose.dev.yaml) используют фиксированные имена и каталог `db_data`. Для тестов с изменением данных нужна отдельная БД.

1. В новой среде создайте локальный `.env`. Задайте `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` и публичный `SITE_URL`. В значениях для URI экранируйте специальные символы. Compose собирает строку подключения из переменных PostgreSQL. Отдельно запущенный backend читает `DATABASE_URL`.
2. Для заведомо новой базы сначала выполните `TRACKLY_INIT_DB=true docker compose -f docker-compose.dev.yaml up -d --wait db`. Для существующей базы сначала пройдите [проверку хранилища](releases.md). Затем в корне выполните `docker compose -f docker-compose.dev.yaml up -d --build`. Для сборки нужны доступ к реестрам и загрузка дорог из Overpass. В dev Compose UI доступен на http://localhost:90, API на http://localhost:8080, PostgreSQL на порту 5432. Административный порт Caddy опубликован только на 127.0.0.1:2019. В dev-конфигурации переменные Google и собственного OIDC намеренно не передаются.
3. Проверьте `GET /health` и `GET /api/feature-flags` на backend. Команда `backend --health-check` обращается к HTTP-серверу по /health. Сервер открывает порт после проверки миграций, возвращает 200 и `ok` при успешном запросе в БД через свой пул, 503 при ошибке или таймауте в две секунды. В dev и при запуске без `TRACKLY_MIGRATION_MODE` [backend](../../backend/src/main.rs) проверяет и применяет встроенные миграции SQLx при запуске. Для подготовки отдельной базы можно выполнить `sqlx migrate run` из каталога backend.
4. Для остановки созданного вами стенда используйте `docker compose -f docker-compose.dev.yaml down`. Данные в каталоге хоста сохраняются.

## Работа с исходниками

Из `frontend/` установите зависимости через `bun install --frozen-lockfile`. Разработка через `bun run dev` использует [Vite на порту 81](../../frontend/vite.config.js), проксирует API, health и metrics на 127.0.0.1:8080. Обычная сборка `bun run build` проверяет типы и формирует dist. Она не создаёт дорожные графы и WASM.

Сборка загружает стили одним файлом. JavaScript редактора, аккаунта и возврата после входа загружается при переходе. Это предотвращает зависание WebKit, когда при закрытии подсказки кнопки начинается загрузка стилей следующего экрана. В PR и релизах CI проверяет первое открытие редактора мышью и клавишей Enter на собранном клиенте. Для локального повтора после сборки выполните `bun run test:e2e --config playwright.design.config.ts --browser webkit --grep "editor loads on first"`.

Bun применяет [патчи](../../frontend/patches/) при локальной установке и [сборке образа](../../frontend/Dockerfile). Leaflet 1.9.4 отменяет лишний кадр Canvas и пропускает завершение зума после удаления карты. Vue Leaflet 0.10.1 завершает отложенный обработчик движения без ошибки при размонтировании. При обновлении этих библиотек проверьте [выход во время зума](../../frontend/e2e/map-races.spec.ts) и [позднее восстановление сессии](../../frontend/e2e/track-detail-races.spec.ts) без патчей и удалите те, которые больше не нужны.

Для самостоятельной сборки с автопрокладкой нужны Rust с целью wasm32-unknown-unknown, wasm-pack и Python. Выполните `bun run build:wasm`, затем [подготовку графов](../../frontend/public/graphs/README.md) и сборку клиента. [Dockerfile](../../frontend/Dockerfile) создаёт оба набора ресурсов при сборке образа. Файлы графа и его манифест должны относиться к одной версии. Отдельный серверный путь `/graphs` использует `FAST_PATHS_GRAPH_DIR`. Клиент через Caddy получает файлы из статики frontend.

Из `backend/` используйте Rust из [rust-toolchain.toml](../../rust-toolchain.toml), PostGIS и SQLx CLI. `cargo gc run --bin backend` запускает API с параметрами `HOST`, `PORT` и `DATABASE_URL`. Для подключения к production не используйте локальные тестовые значения.

## Проверки

| Область | Как воспроизвести |
| --- | --- |
| Backend | Из backend выполнить `cargo gc fmt --check`, `cargo gc clippy --all-targets -- -D warnings`, `cargo gc test`. После миграций в изолированной БД с PostGIS и корректными DATABASE_URL и TEST_DATABASE_URL выполнить `cargo gc test -- --ignored --test-threads=1`. |
| Frontend | Из frontend выполнить `bun run typecheck`, `bun run test` и `bun run build`. |
| Обычные сценарии | `bun run test:e2e` использует [основную конфигурацию](../../frontend/playwright.config.ts). Она запускает Vite или использует уже доступный стенд на 81. Некоторые старые тесты явно обращаются к localhost:8080. |
| Дизайн | `bun run test:e2e --config playwright.design.config.ts` использует [собранный клиент](../../frontend/playwright.design.config.ts). Для данных применяются фикстуры и запросы к TRACKLY_TEST_API. Пути TRACKLY_BUILD_DIR и TRACKLY_EVIDENCE_DIR можно переопределить. |
| Живой стенд | Укажите TRACKLY_LAN_URL и выполните `bun run test:e2e --config playwright.lan.config.ts`. Обязательны [условия сценариев](../../frontend/playwright.lan.config.ts), в том числе графы, рабочие API и отдельные исходные данные. Тест аккаунта требует HTTP на loopback и DATABASE_URL изолированной локальной БД, создаёт и удаляет тестового пользователя. Тест небезопасного контекста требует отдельного LAN-адреса. |
| Обновление | Из корня запустите `bash ops/tests/upgrade.sh <backend> <frontend>` с двумя локальными образами с OCI revision текущего коммита, полной историей Git, SQLx CLI, jq, Bun, Chromium и зависимостями frontend. Для PG17 задайте `PROD_FILE=docker-compose.aarch64.prod.yaml`. По умолчанию тест берёт 12 миграций из 5edffbd. Для перехода с 22 миграций задайте `SOURCE_REVISION=74a22a6d6f54a76191e8de4dbb098276c3d0c85b`. В отдельном Compose-проекте используются исторические SQL и Caddyfile, исходные контейнеры имитируются метками ревизии. |
| Прокси | Из frontend выполните `bash tests/caddy-routing.test.sh`. Нужны Docker и свободный локальный порт 55880. |

Для браузерных тестов установите требуемые движки Playwright. [CI](../../.github/workflows/ci.yaml) проверяет Rust, БД и клиент. В PR и релизах обычный smoke-набор включает импорт дубликата, Escape в поиске, восстановление после ошибки API, [действия на карте](../../frontend/e2e/map-races.spec.ts) и [переходы между карточками и редактором](../../frontend/e2e/track-detail-races.spec.ts). Метка `run-e2e` запрашивает полную основную конфигурацию. LAN-набор запускается отдельно. Проверка Docker обращается к API через Caddy. Публикация образов доступна только для [стабильных релизов с заметками об обновлении](releases.md). Автоматического развёртывания на целевой машине этот workflow не выполняет.

### Покрытие тестами

При push в `master` CI собирает два отчёта LCOV. Для Rust используется `cargo llvm-cov`, для Vue — Vitest с V8. CI передаёт отчёты в [Codecov](https://app.codecov.io/gh/like-a-freedom/trackly) с флагами `backend` и `frontend`. Для отправки нужен секрет GitHub Actions `CODECOV_TOKEN`. Ошибка отправки останавливает соответствующее задание. В PR тесты выполняются без отправки отчётов.

Проверки PostGIS, примеры из документации Rust и E2E выполняются отдельно и в показатель покрытия не входят.

### Повторное использование сборок в CI

Backend сохраняет кэш зависимостей Rust для себя, PostGIS и E2E. Задание frontend сохраняет кэш пакетов Bun по lock-файлу. Остальные задания читают эти кэши. Каждая установка Bun проверяет lock-файл. В PostGIS схему применяет `backend --migrate`, в E2E — сам сервер до первого успешного ответа на `/health`. Отдельный SQLx CLI нужен для исторических миграций при проверке обновлений.

Образы amd64 собираются параллельно. Задание Docker получает оба образа из артефактов текущего запуска и проверяет три сценария обновления одновременно в отдельных Compose-проектах. Артефакты `smoke-*` хранятся сутки. Если они уже удалены, для повтора Docker-проверок перезапустите сборки образов вместе с проверками. Это ограничение не относится к манифесту `verified-release`.

Для стабильного релиза CI дополнительно компилирует backend под arm64. Статические файлы клиента, WASM и дорожные графы собираются на архитектуре сборщика. Публикация использует кэш BuildKit по образу и архитектуре. Условия выпуска и проверка digest описаны в [порядке выпуска](releases.md#порядок-выпуска).

## Развёртывание

Для [amd64](../../docker-compose.amd64.prod.yaml) и [aarch64](../../docker-compose.aarch64.prod.yaml) используются разные образы PostGIS. Перед изменением версии PostgreSQL проверьте совместимость тома и восстановление резервной копии. Укажите публичный HTTPS-адрес, точные [адреса возврата настроенных провайдеров](auth.md) и правила доверия прокси по [ADR 0044](../adr/0044-explicit-proxy-trust.md). Настройки окружения процесса должны быть переданы через выбранный Compose-файл или override. Одного добавления параметра в .env может быть недостаточно.

Доступность редактора определяет `FEATURE_EDITOR` на сервере. Только точная строка `false` выключает его. Отладочные маршруты требуют `DEBUG_ENDPOINTS=true`. Ограничения импорта, обогащение и режимы выборки описаны в [спецификации треков](tracks.md). [Мониторинг](../../observability/README.md) настраивается отдельно.

### Первая установка production

Выберите `COMPOSE_FILE` для своей архитектуры, заполните `.env` и закрепите пару образов из [релиза](releases.md). Команды ниже предназначены только для пустого каталога нового проекта. Для существующей установки используйте [процедуру обновления](releases.md).

```sh
docker compose pull backend frontend
TRACKLY_INIT_DB=true docker compose up -d --wait db
docker compose run --rm --no-deps -T backend --migrate
docker compose up -d --no-build --pull never --wait
```

При первой инициализации PostgreSQL записывает в PGDATA файл `.trackly-system-id`. Сохраните идентификатор отдельно в `TRACKLY_DB_SYSTEM_ID`. Эта настройка имеет приоритет над файлом. Для установки из исходников вместо pull соберите оба образа из одного коммита с меткой `org.opencontainers.image.revision`. Для production Compose действует `TRACKLY_MIGRATION_MODE=verify`. Сервер отказывается стартовать при неприменённых миграциях. Публичный Caddy отвечает 404 на /metrics, сборщик использует внутренний адрес backend.
