# AGENTS.md — Trackly Project Instructions

## Product Overview
Trackly displays, imports, draws and shares GPS tracks on a map. Guests manage their own tracks with a browser session. Signed-in users can migrate guest data and manage visibility in their account. Import accepts GPX and KML with a category and detects identical files. The editor supports optional categories, automatic road routing within coverage, direct lines and local drafts. Preserve recorded GPS data and missing measurements. See the [specifications](README.md) for precise contracts.

## Tech Stack
<EXTREMELY_IMPORTANT>
1. Strictly use bun for JavaScript/TypeScript runtime environment related instead of npm.
2. Always respond in language which the question was asked.
</EXTREMELY_IMPORTANT>
- Frontend: **Vue** (+ Leaflet / OpenStreetMap) 
- Backend: **Rust (Axum)**
- DB: **PostgreSQL + PostGIS**, SQLx migrations via **sqlx migrate**
- API: **REST**
- Containerization: **Docker** (no Kubernetes)

## Core Rules (must/never)
- Always respond in user's language.
- For JS/TS commands use **bun** (not npm).
- For Git questions, use **@terminal** prefix.
- Do not start frontend, backend or database services unless authorized. Check existing listeners first. Vite defaults to 81, development Compose serves the UI on 90, the backend on 8080 and PostgreSQL on 5432. Use an isolated database for destructive tests.
- Make minimal, surgical changes only - no unnecessary refactoring.
- Follow SOLID/DRY/KISS/YAGNI and 12-factor app methodology.
- Use environment variables for configuration.
- All DB schema changes must go through **sqlx migrate**.
- For dependency info, use **#context7**.
- Prefer ready-made libraries/solutions (see https://github.com/pka/awesome-georust).
- Ask user only about security, performance, or architectural trade-offs; resolve everything else autonomously.
- If user needs to do something (e.g., AWS/Supabase config), state it clearly.

## Architecture

### General Principles
- Follow SOLID, DRY, KISS, YAGNI and 12-factor app methodology
- Use well-structured monolithic architecture with modular services
- Keep services modular within the monolith to facilitate future refactoring if needed

### Frontend
- Use Vue.js for building the user interface
- Use the fetch-based [HTTP client](frontend/src/http-instance.ts) for normal API calls. Keep authentication bootstrap and renewal independent of automatic Bearer injection. Coordinate session cookie changes via [sessionRequest](frontend/src/auth/session-request.ts).
- Use Leaflet for map rendering and geospatial data visualization
- Ensure the frontend is responsive and works well on different devices

### Backend
- Use Rust with Axum for building the RESTful API
- Use SQLx for database interactions
- Implement proper error handling and logging
- Keep persistent login state, session rotation and data ownership in PostgreSQL. Reuse the same signing configuration across replicas.
- Use Docker for containerization

### Database
- Use PostgreSQL with PostGIS for geospatial data storage
- Use SQLx for database migrations and interactions
- Ensure the database schema is well-defined and normalized
- Implement proper indexing for performance optimization

### Development Practices
- Use TDD (Test Driven Development) for writing tests before implementing features
- Write unit tests for both frontend and backend components
- Use integration tests to ensure the components work together as expected
- Use Git for version control, with clear commit messages and branching strategies
- Document the API endpoints using OpenAPI or Swagger

## Browser Automation & E2E Testing

### agent-browser (development / exploratory)
- Use `agent-browser` for dev-time exploration, debugging, and reproducing UI issues.
- Quick commands:
  - `agent-browser open <url>` — navigate to a page
  - `agent-browser snapshot -i --json` — interactive elements with refs (recommended for AI)
  - `agent-browser click @e1` / `agent-browser fill @e2 "text"` — interact using refs
  - `agent-browser screenshot [path]` — capture screenshots
- Best for: reproducing flows, finding stable refs/selectors, interactive debugging, and generating quick checks.

### Playwright (automated E2E / regressions / CI)
- Use **Playwright** for formal end-to-end tests, regression suites, and CI test runs.
- Tests live in `frontend/e2e`. From `frontend/` run the matching configuration per [operations](docs/specs/operations.md).
  - `bun run test:e2e` — run the default Playwright configuration
  - `bun run test:e2e --grep "name"` — run filtered tests
- Workflow: reproduce flow with `agent-browser` → add stable selectors / `data-testid` → implement Playwright test → run locally and in CI.
- Best practices: prefer deterministic selectors (`data-testid`), use semantic locators, add `expect`/wait checks to avoid flakiness, keep tests focused and independent.

## Coding Standards

### Naming Conventions
- PascalCase: component names, interfaces, type aliases
- snake_case/camelCase: variables, functions, methods (depending on language conventions)
- _underscore prefix: private class members
- ALL_CAPS: constants
- Comments: English only

### Error Handling
- Use try/catch blocks for async operations
- Always log errors with contextual information
- Handle errors gracefully and return appropriate error messages
- Never expose sensitive data in error messages

### Code Quality
- Write minimal, necessary code only
- Minimize dependencies and coupling
- Keep abstractions simple and focused
- Write clear, self-documenting code
- No sweeping changes or unrelated edits
- Make code precise, modular, testable
- Don't break existing functionality
- Leave NO TODOs, placeholders, or missing pieces
- Ensure code is complete and fully implemented
- All code MUST be fully optimized: maximize algorithmic efficiency (big-O), follow style conventions, maximize code reuse (DRY), no technical debt
- Cover code with unit tests (TDD approach preferred)
- Run specific tests related to code changes

## Rust (Backend)

### Key Principles
- Write clear, concise, and idiomatic Rust code
- Use async programming with `tokio` for concurrency
- snake_case for variables/functions, PascalCase for types/structs
- Prefer Result and Option over unwrap() or panicking
- Use pattern matching and ? for error handling
- Favor immutability—use let before let mut
- Use `cargo gc clippy`, `cargo gc fmt --check` and `cargo gc check` regularly
- Document public functions and modules with /// doc comments

### Async Programming
- Use `tokio` for async runtime and task management
- Implement async functions using `async fn` syntax
- Leverage `tokio::spawn` for task spawning
- Use `tokio::select!` for managing multiple async tasks and cancellations
- Favor structured concurrency with scoped tasks and clean cancellation paths

### Error Handling
- Embrace Result and Option types
- Use `?` operator to propagate errors in async functions
- Implement custom error types using `thiserror` or `anyhow`
- Handle errors and edge cases early

### Testing
- Write unit tests with `tokio::test` for async tests
- Use #[cfg(test)] and #[test] annotations
- Use test modules alongside the code they test (mod tests { ... })
- Use deterministic fixtures or mock servers for external services
- Write integration tests in tests/ with descriptive filenames

### Security Rules
1. **Avoid Unsafe Code** - Do not use `unsafe` unless absolutely necessary
2. **Validate All External Input** - Validate type, length, and format before use
3. **Handle Errors Explicitly** - No unwrap() or expect() on values that may error
4. **Prevent Integer Overflows** - Use checked arithmetic
5. **Avoid Panics in Production** - Handle errors gracefully
6. **Do Not Expose Sensitive Data** - Never log secrets or credentials
7. **Use Strong Types** - Use newtype wrappers for sensitive data
8. **Limit Third-Party Crates** - Only use well-maintained and trusted crates
9. **Avoid Dynamic Code Execution** - No eval-like behavior with untrusted input
10. **Prefer Immutability** - Reduce risk of unintended side effects

### References
- [The Rust Book](https://doc.rust-lang.org/book/)
- [Rust API Guidelines](https://rust-lang.github.io/api-guidelines/)
- [Tokio Documentation](https://docs.rs/tokio/latest/tokio/)
- [Axum Web Framework](https://docs.rs/axum/latest/axum/)

## SQL Security

All SQL code must follow these security rules:

1. **Always Use Parameterized Queries** - Never concatenate user input into SQL strings. Always use prepared statements with SQLx.
   ```rust
   // UNSAFE - Never do this
   let query = format!("SELECT * FROM users WHERE username = '{}'", username);
   
   // SAFE - Always do this
   sqlx::query!("SELECT * FROM users WHERE username = $1", username)
   ```

2. **Validate and Sanitize All Input** - Validate type, length, and format. Use allow-lists where possible.

3. **Avoid Dynamic SQL** - Do not build table or column names from user input. If unavoidable, strictly validate and allow-list all dynamic parts.

4. **Use Least Privilege Database Accounts** - Never use admin or superuser accounts for application queries.

5. **Do Not Expose Database Errors to Users** - Log errors securely and show generic error messages.

6. **Avoid Storing Sensitive Data in Plaintext** - Use strong, salted hashing for passwords and encryption for sensitive fields.

7. **Close Database Connections Properly** - Always close connections to avoid resource leaks.

## Vue (Frontend)

### TypeScript Guidelines
- Use TypeScript for all new code
- Follow functional programming principles where possible
- Use interfaces for data structures and type definitions
- Prefer immutable data (const, readonly)
- Use optional chaining (?.) and nullish coalescing (??) operators

### Component Guidelines
- Use functional components with composition API
- Keep components small and focused
- Use descriptive variable and function names
- Event handlers should be named with "handle" prefix (e.g., handleClick)
- Implement accessibility features (tabindex, aria-label, etc.)
- Use consts instead of functions where appropriate

### Code Implementation
- Use early returns whenever possible for readability
- Use Tailwind utilities and the shared tokens in [DESIGN.md](DESIGN.md). Follow existing scoped styles for complex map controls.
- Write clear, self-documenting code
- Fully implement all requested functionality - no TODOs or placeholders
- Include all required imports
- Ensure code is complete and verified

## Documentation
- Keep README.md and internal specifications current with each behavior change. Cover the affected scenarios in backend and frontend tests, including browser regressions. Review the rendered desktop and mobile states for visual consistency, keyboard access, recovery and unnecessary steps.
- Before changes, read the relevant [specifications](docs/specs/) and [ADRs](docs/adr/). Keep existing user flows and data contracts intact.
- Update affected specs and [OpenAPI contracts](docs/api/) with verified behavior. Record architectural decisions in ADRs. Keep open work in [BACKLOG.md](BACKLOG.md). Do not commit plans, audit snapshots or generated browser reports.
