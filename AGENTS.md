# Repository Guidelines

## Project Structure

`main.go` starts the Wails 3 desktop app. The Go packages under `internal/` handle desktop services, MQTT connections, profile migration, and message storage. Keep service methods in `internal/desktop/` aligned with the React bridge in `src/lib/desktop.ts`.

React components live in `src/components/` and session hooks in `src/hooks/`. The browser uses `src/lib/mqtt.worker.ts` and utilities in `shared/`. Find icons in `public/icons/` and build and installation scripts in `scripts/`.

## Development and Builds

Use Node.js 22.12+, Go 1.26, and the Wails CLI version in `go.mod`. Check [platform prerequisites](docs/INSTALL.md), then run `npm ci`.

- `npm run dev` starts Vite at `localhost:3000`. Browser connections require WebSockets.
- `npm run desktop:dev` starts Wails with native MQTT support.
- `npm run build` type-checks React and writes the web bundle to `dist/`.
- `npm run desktop:package` builds the app and installers in `release/`.
- `task install` builds the checkout and installs or updates the current user's app. Close the app first.

## Coding Style

Use two-space indentation, single quotes, and semicolons in TypeScript. Name components in PascalCase (`BrokerSidebar.tsx`) and hooks with a `use` prefix (`useBrokerSession.ts`). Run `npm run lint` for TypeScript checks. Format Go with `gofmt` and run `go vet ./...`.

## Testing

Run `npm test` for `node:test` cases in `tests/*.test.ts`. Place Go `TestXxx` functions in adjacent `*_test.go` files and run `go test -race ./...`. CI has no numeric coverage threshold. Add regression tests for changed behavior.

For desktop changes, run `npm run test:desktop` in a graphical session. It uses a temporary profile and a loopback MQTT broker. When changing subscriptions, verify that `#` and `/#` require manual activation after every reconnect.

## Commits and Pull Requests

Follow the recent `feat:`, `fix:`, `refactor:`, and `chore:` prefixes with a short imperative summary. Describe the behavior change, link related issues, and list checks run. Include screenshots for UI changes. Redact credentials and private payloads from screenshots, logs, and fixtures.
