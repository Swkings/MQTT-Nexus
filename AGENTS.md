# Repository Guidelines

## Project Structure

`main.go` starts the Wails 3 desktop app. Packages under `internal/` handle desktop services, MQTT connections, profiles, storage and updates. After changing `internal/desktop/`, run `wails3 generate bindings -b -ts -i -noevents`, commit the generated `frontend/bindings/` and check `frontend/src/lib/desktop.ts`.

React components and hooks live in `frontend/src/components/` and `frontend/src/hooks/`. The browser uses `frontend/src/lib/mqtt.worker.ts` and `frontend/shared/`. Find native icons, Wails configuration and platform Taskfiles in `build/`. Installation and release tools live in `scripts/`.

Maintain the application version only in the root `version.yaml`. Use `major.minor.patch` without a leading `v` and verify with `task version`.

## Development and Builds

Use Node.js 22.12+, Go 1.26 and the Wails CLI version in `go.mod`. Check [platform prerequisites](docs/INSTALL.md), then run `npm --prefix frontend ci` from the root. The Wails CLI also runs development tasks, e.g. `wails3 task dev`.

- `task run:web` starts Vite at `localhost:3000`. Browser connections require WebSockets.
- `task dev` starts Wails with native MQTT support.
- `task build:web` refreshes bindings and writes the web bundle to `frontend/dist/`.
- `task build` writes the desktop app to `bin/`. Launch it with `task run`.
- `task package` builds the app and installers in `release/`.
- `task install` builds the checkout and installs or updates the current user's app. Close the app first.

For release previews use `task release -- --dry-run` with standalone Task or `wails3 task release CLI_ARGS=--dry-run` with Wails. Wails 3.0.0 ignores arguments after `--`.

## Coding Style

Use two-space indentation, single quotes, and semicolons in TypeScript. Name components in PascalCase (`BrokerSidebar.tsx`) and hooks with a `use` prefix (`useBrokerSession.ts`). Format Go with `gofmt`. Run `task lint` for TypeScript checks and `go vet`.

## Testing

`task test` runs `node:test` cases in `frontend/tests/*.test.ts` and `scripts/tests/*.test.mjs`, plus Go tests. Place Go `TestXxx` functions in adjacent `*_test.go` files and run `go test -race ./...`. CI has no numeric coverage threshold. Add regression tests for changed behavior.

For desktop changes, run `task test:desktop` in a graphical session. It uses a temporary profile and a loopback MQTT broker. When changing subscriptions, verify that `#` and `/#` require manual activation after every reconnect.

## Commits and Pull Requests

Follow the recent `feat:`, `fix:`, `refactor:`, and `chore:` prefixes with a short imperative summary. Describe the behavior change, link related issues, and list checks run. Include screenshots for UI changes. Redact credentials and private payloads from screenshots, logs, and fixtures.
