# MQTT Nexus guide

[Connect](#connect-to-a-broker) · [Subscribe](#subscriptions) · [Inspect](#inspect-live-messages) · [Publish](#publish-a-message) · [History](#search-saved-messages) · [Storage](#message-storage) · [Updates](#in-app-updates) · [Development](#development) · [Releases](#publishing)

## Connect to a broker

1. Open **Brokers → Add broker** and name the connection. In **Host**, enter only the hostname or IP address. Set the protocol, port and WebSocket path separately.
2. Enter credentials if your broker requires them. Keep the generated client ID or supply a unique one.
3. Choose **Add Broker**, then **Connect** on the saved entry. Switching to another broker closes the active connection and clears the live view and publish draft. Saved messages remain in [History](#search-saved-messages).

Both clients use MQTT 3.1.1. The connection form suggests the following ports and paths. Use the actual listener settings from your broker.

| Transport | Port | Path | Desktop | Browser |
| --- | ---: | --- | --- | --- |
| `mqtt://` over TCP | 1883 | — | Yes | No |
| `mqtts://` over TLS | 8883 | — | Yes | No |
| `ws://` over WebSocket | 8083 | `/mqtt` | Yes | Yes |
| `wss://` over secure WebSocket | 8084 | `/mqtt` | Yes | Yes |

### Manage brokers

Use **Brokers** to choose which connections appear in the sidebar. To keep a short list, select **Hide all**, search by name or address, then choose **Show results**. Visibility changes save immediately. Hiding a broker keeps its connection, subscriptions and history intact.

Open **Configuration** to edit the broker list as JSON. Select a broker in the preview to jump to its settings, or use the crosshair beside a syntax error to locate the affected line. Keep each `id` unchanged to preserve its history association. **Save changes** validates the list and leaves the libraries and theme untouched. The editor can display saved passwords.

Use the top-left buttons to show or hide **Brokers** and **Topic tree**. Drag a panel's right edge or focus the divider and press ← or → to change its width for this session. Double-click to reset. On small screens these panels open over the workspace.

## Subscriptions

Once connected, enter a filter in **Subscriptions** and click **+**. Use `+` for one topic level and `#` for all remaining levels. For example, `factory/+/status` matches `factory/assembly/status` and `factory/packing/status`.

| Filter | On each connection |
| --- | --- |
| `factory/assembly/status`, `factory/+/status`, `factory/#` | Enabled filters resubscribe automatically. Starring a filter while connected also subscribes to it. |
| `#`, `/#` | Enable these manually after every connection and reconnect. Starring them does not activate them. |

**Topic tree** shows exact topics as soon as the broker confirms the subscription. For wildcard filters, the tree shows matching topics from the live message index. A topic leaves the tree when its last matching subscription ends.

### Reuse filters across brokers

- Open **Manage saved libraries** at the bottom of the sidebar. **Topics** lets you save individual filters or groups, with an optional name. You can also save hosts and credentials here.
- In the broker editor, pick saved filters by name or path. **Use all** adds a whole group. Existing rows stay in place and new filters start unchecked. Select **Auto** to subscribe on connect. With **Edit as text**, newly typed filters default to automatic subscription, except for the manual filters above.
- To add saved filters without reconnecting, click **Choose saved topics** beside **Subscriptions**. Toggle a row to start or stop receiving messages. Filters from the library stay listed when unchecked. A count of `1/4` means one of four filters is active.

Click the **Subscriptions** heading to collapse the list without changing subscriptions. Drag the top divider or focus it and press ↑ or ↓ to resize the list up to half the sidebar height. Double-click to reset.

## Inspect live messages

Select a topic in **Topic tree** and open **Messages**. **Latest** formats JSON and **Raw** shows the original payload. Once two messages are available for the topic, **Inline** highlights changes from the previous message and **Split** puts the two payloads side by side.

| To do this | Use this control |
| --- | --- |
| Focus on a few JSON fields | Open **Filter JSON fields**, select paths and choose **Show selected fields only**. |
| Plot field values | Click the chart icon beside a number, string or boolean. Numeric values use lines and categories use steps. |
| Read earlier messages | Click the list icon and search **Recent** by topic, payload or time. Hover over the list or pause it to keep the rows still while the latest message and charts continue updating. |
| Generate a model | Select **Generate code structure from JSON** for the latest JSON object or array. Choose Go, Python, TypeScript, Java or C++ and copy the inferred structure. Review types and optional fields against other samples. |
| Fit long lines | Toggle **Wrap long lines** in the message viewer or code generator. |

**Live rows per topic** controls the recent window used by search and charts. **Clear all messages** clears the live view. Use [History](#search-saved-messages) to find older records.

## Publish a message

1. Open **Publish**. Choose **Existing** or enter a **Custom** topic such as `factory/assembly/cmd`. Publish topics cannot contain `+` or `#`.
2. Enter the payload. In this field and the broker configuration editor, **Format JSON** or **Alt+Shift+F** applies two-space indentation to the draft. Saving or sending is a separate step.
3. Choose a QoS level and select **Publish**. If no active subscription covers the topic, the app subscribes before sending. The broker must allow this subscription for the send to proceed.

QoS 0 has no acknowledgement. For QoS 1 and 2, the confirmation comes from the broker. Check the device's status topic separately to verify that it acted on a command. The draft survives tab changes on the same broker.

## Search saved messages

**History** works while disconnected, including for topics you have unsubscribed from.

1. Search **Broker** by name or address, including connections hidden from the sidebar. Changing this selection resets the history topic and leaves the live connection alone.
2. Choose an exact **Topic**. Type to filter the suggestions or enter a full topic name and press Enter. The list shows up to 50 matches. Selecting a topic in the live tree fills both fields for the active broker.
3. Optionally set **From** and **To** in local time, then choose **Search**. The last second is inclusive. On narrow screens, open **Date range** first.
4. Use the sort arrow to switch between newest and oldest first. Choose 10, 20, 50 or 100 records per page. You can cancel a long search. If a file expires while you are paging, run the search again.

**Auto-refresh** is off by default. Enabling it checks immediately and every three seconds while History is visible. New messages appear at the bottom in ascending order and at the top in descending order. Expand a record to keep it in place during refresh.

Page boundaries stay fixed during refresh, so a page can temporarily show extra records. If a burst of messages leaves a gap, select **Browse latest** and page back. Multiple browser tabs can write files with overlapping timestamps at page boundaries.

## Message storage

Open **Message storage** with the drive icon at the bottom of the Brokers sidebar. The app saves incoming messages as plain-text JSONL files by broker and topic.

- **Desktop** — Choose **Open folder** to inspect `messages/` in your [desktop profile](#desktop-profiles).
- **Browser** — A worker writes to `mqtt-nexus-messages` in the origin private file system (OPFS). Use HTTPS or localhost and a browser with OPFS and Web Locks support. Clearing site data also removes the logs.

| Setting | Default | Behavior |
| --- | ---: | --- |
| File size | 1 MiB | Set 1–1024 MiB. Size counts UTF-8 bytes including each newline. |
| Minimum messages | 500 | Increase this to keep more messages together. Rotation requires **both** size and count thresholds. |
| Retention | 7 days | Choose 1–3650 days or disable automatic deletion. Cleanup runs at startup, hourly and after settings changes. |

For example, at 4 KiB per line, a file reaches 1 MiB after 256 records. With the defaults it closes after 500 records at about 1.95 MiB. An unfinished file can resume after a restart. Retention starts at the last write to each file, including unfinished files.

### File format and read limits

For broker ID `local` and topic `factory/line/temperature`, the relative path is `b-local/factory/line/temperature/messages-<time>-<uuid>.jsonl`. Directory names escape unsafe characters, uppercase letters and empty levels. Very long levels or suffixes use a digest.

Each line stores the broker ID, original topic, receive timestamp in milliseconds, QoS and payload. For invalid UTF-8 the payload uses Base64 and the record includes `"encoding":"base64"`. When a completed file's time range is known, its final record includes `"segmentTime":[minMs,maxMs]`. Date searches can skip that file by reading its tail. Older files remain searchable.

The live index holds up to 50,000 recent file offsets, up to 1,000 per topic and 4 MiB of topic names. History scans the selected topic in 64 KiB blocks. Each live or history read returns up to 2 MiB or a single larger record.

## Desktop profiles

Close the previous desktop app before upgrading. If `preferences.json` is missing, the first launch looks for saved brokers, subscriptions, favorites, libraries and theme in the previous packaged app's Chromium profile. It writes imported settings to `preferences.json`, preserves the original database and reuses the existing `messages/` directory and storage settings.

| Platform | Default profile |
| --- | --- |
| Linux | `$XDG_CONFIG_HOME/mqtt-nexus` or `~/.config/mqtt-nexus` |
| macOS | `~/Library/Application Support/mqtt-nexus` |
| Windows | `%APPDATA%\mqtt-nexus` |

The app also recognizes profiles named `MQTT Nexus` or `MQTT-Nexus`. To move settings to another machine or browser origin, use **Export configuration** and **Import configuration** in the Brokers sidebar. Importing closes the current connection and replaces broker settings, libraries and theme. Message logs stay separate.

> [!CAUTION]
> Configuration exports and preferences can contain saved credentials. Message logs can contain private payloads. Keep these files private and redact sensitive values before sharing screenshots.

## In-app updates

Packaged and locally installed desktop builds check for stable GitHub releases at startup and every six hours when no update is pending. A dot on the monitor icon at the bottom of the **Brokers** sidebar indicates an available update. Click the icon (**Check for updates**) to review the version and download size or to check manually.

Choose **Update in background** to start the download and close the dialog. You can keep working during download, verification and installation. Click the same icon to check progress or retry a failed update. Quitting cancels an unfinished download. Once installation succeeds, quit and reopen MQTT Nexus to use the new version.

The updater checks the download size and SHA-256 digest supplied by GitHub. Linux local and standalone installations use the compressed `.gz` executable. System packages require the matching DEB or RPM and system authorization. AppImage installations use the matching AppImage. Windows uses the portable `.exe` and macOS uses the signed app in the ZIP. Check `~/.mqtt-nexus/main.log` for desktop errors.

To update from a local checkout, close the app and run `task install`. On Linux, keep `~/.local/bin` ahead of `/usr/bin` in `PATH`. If Bash still starts an older copy, run `hash -r` and check `command -v mqtt-nexus`.

## Development

Run commands from the repository root. Use Node.js 22.12 or later and npm. Desktop development also requires Go 1.26 and the Wails CLI version pinned in [go.mod](../go.mod). Add Go's binary directory to `PATH` and check the [platform prerequisites](INSTALL.md). Linux builds require GTK 4, WebKitGTK 6.0 and X11 development files.

```bash
go install github.com/wailsapp/wails/v3/cmd/wails3@v3.0.0
npm --prefix frontend ci
wails3 dev
```

Use `wails3 dev -port 9246` to change the desktop development port. For browser development, run `npm --prefix frontend ci` and `npm --prefix frontend run dev`, then open [localhost:3000](http://localhost:3000).

The following `task` commands use the standalone Task CLI. Wails includes a runner too. For example, `wails3 task dev` starts desktop development. See [Publishing](#publishing) for the different release preview syntax.

### Checks

| Command | What it checks |
| --- | --- |
| `task lint` | TypeScript types and `go vet` |
| `task test` | Frontend, packaging scripts and Go tests |
| `go test -race ./...` | Go tests with the race detector |
| `task test:desktop` | Desktop smoke test in a graphical session |

The smoke test uses a temporary profile and a loopback MQTT broker. It switches theme, loads storage settings, subscribes, publishes, checks live and saved messages and imports a test backup. After subscription changes, also verify that `#` and `/#` require manual activation after every reconnect.

## Build and distribution

| Command | Result |
| --- | --- |
| `task run:web` | Start Vite for the browser app |
| `task build:web` | Refresh Wails bindings and compile React into `frontend/dist/` |
| `task build` or `wails3 build` | Build the native app with embedded frontend assets in `bin/` |
| `task run` | Launch the existing desktop build |
| `task package` or `wails3 package` | Build desktop packages in `release/` |
| `task install` | Install or update this checkout for the current user. Close the app first. Aliases include `task install:app` and `task update:app`. |

Linux packaging creates DEB, RPM and a compressed executable. Use `wails3 package APPIMAGE=true` to add an AppImage. Windows builds a portable executable and an NSIS installer. macOS builds an app bundle, ZIP and DMG. See the [installation guide](INSTALL.md) and [Windows instructions](WINDOWS_INSTALL.md) for build tools and signing details.

### Application version

Maintain the app version only in the root [version.yaml](../version.yaml). Set `version` to `major.minor.patch` without a leading `v`. It drives the updater, package metadata, asset names and default release tag. Verify it with `task version`. On Linux, run `bin/mqtt-nexus --version` after `task build` to check the embedded version.

## Publishing

> [!WARNING]
> **Check the runner before previewing a release.** Wails 3.0.0 ignores arguments after `--`. Passing the standalone Task syntax to Wails can start a real upload. Use the correct column below for all three preview commands.

| Preview | Standalone Task CLI | Wails CLI |
| --- | --- | --- |
| Build locally without uploading | `task release -- --dry-run` | `wails3 task release CLI_ARGS=--dry-run` |
| Preview the GitHub Actions request | `task release:all -- --dry-run` | `wails3 task release:all CLI_ARGS=--dry-run` |
| List existing assets without contacting GitHub | `task upload -- --dry-run` | `wails3 task upload CLI_ARGS=--dry-run` |

For an actual release, authenticate the GitHub CLI and push the intended commit first. The two release tasks target `v<version>`, include `SHA256SUMS` and refuse to replace a tag pointing to a different commit.

- `task release` builds and uploads local packages from `release/v<version>/`. Linux also builds the Windows packages and includes AppImage by default.
- `task release:all` dispatches the [GitHub Actions workflow](../.github/workflows/build-desktop.yml) for Linux, Windows and macOS. Follow the run in Actions after dispatch.
- `task upload` selects existing packages from the root of `release/` by default. It can create a missing release and replace assets with matching names.

Ordinary build, package and install commands do not publish. See the [release command reference](QUICK_REFERENCE.md#发布) for additional flags.

## Project structure

| Path | Responsibility |
| --- | --- |
| `main.go`, `assets_*.go` | Wails window, application lifecycle and frontend assets |
| `version.yaml`, `internal/appinfo/` | Application version and metadata reader |
| `Taskfile.yml`, `build/` | Shared tasks, Wails configuration and platform packaging |
| `internal/desktop/`, `frontend/src/lib/desktop.ts` | Go service, Wails calls and session events |
| `internal/mqttclient/` | Paho Go connections, reconnects, acknowledgements and message recording |
| `internal/storage/`, `internal/profile/` | Native JSONL logs, live index, history, retention, preferences and migration |
| `frontend/src/`, `frontend/shared/` | React UI, shared types and browser MQTT.js worker storage |
| `frontend/bindings/` | Generated TypeScript bindings |
| `scripts/`, `frontend/tests/`, `scripts/tests/` | Installation and release tools, frontend and packaging tests |

After changing `internal/desktop/`, run `wails3 generate bindings -b -ts -i -noevents`, check `frontend/src/lib/desktop.ts` and commit the generated bindings with the change.
