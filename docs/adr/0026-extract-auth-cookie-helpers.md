# Extract auth cookie helpers to eliminate 5x duplication

> Актуализация · 25 декабря 2026. Выделение cookie helpers сохраняется, но приведённая цепочка Secure/SameSite описывает исходный этап. Текущие свойства cookies зависят от назначения и HTTPS-конфигурации; OAuth flow cookie использует SameSite=Lax по поправке [ADR 0040](0040-delete-dead-auth-and-tooltip-helpers.md). Не следует применять Strict ко всем cookies по этому примеру.

The auth handler builds cookies identically in 5 places (login, refresh, logout, logout-all, delete-account). Each site repeats the same `.http_only(true).secure(true).same_site(Strict)` chain. We extract `set_auth_cookies(headers, access, refresh, config)` and `clear_auth_cookies(headers)` as private helpers.
