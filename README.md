# MQTT Nexus - MQTT Desktop Client 🚀

<div align="center">

[![Wails 3](https://img.shields.io/badge/Wails-3-C93131)](https://v3.wails.io/)
[![React](https://img.shields.io/badge/React-19-61dafb?style=flat&logo=react)](https://reactjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?style=flat&logo=typescript)](https://www.typescriptlang.org/)
[![MQTT](https://img.shields.io/badge/MQTT-All_Protocols-CC0000?style=flat&logo=mqtt)](https://mqtt.org/)

**Cross-platform MQTT client for inspecting, comparing and publishing messages**

[Features](#features) • [Quick Start](#quick-start) • [Protocols](#protocol-support) • [Documentation](#documentation)

</div>

---

## Features

### MQTT 3.1.1

- ✅ **mqtt://** - TCP protocol for native connections (desktop only)
- ✅ **mqtts://** - TLS/SSL encrypted TCP (desktop only)
- ✅ **ws://** - WebSocket protocol for browser compatibility
- ✅ **wss://** - Secure WebSocket for encrypted web connections

> **Note**: Browser environment only supports `ws://` and `wss://`. For full MQTT protocol support, use the Wails desktop app.

### Manage brokers

Open **Brokers** in the top toolbar. Check the brokers you want in the sidebar. To start with a short list, choose **Hide all**, search by name or address, then choose **Show results**. Changes save immediately. Hiding a broker keeps its connection, subscriptions and history intact.

Choose **Configuration** to edit the broker list as JSON. Select a broker in the preview to jump to its settings, or use the crosshair beside a syntax error to find the affected line. Keep each `id` unchanged to preserve its history association. The editor can display saved passwords. **Save changes** validates the list and leaves the shared libraries and theme untouched.

In the configuration editor and **Publish** payload field, click the `{}` icon or press **Alt+Shift+F** to format JSON with two-space indentation. Formatting only changes whitespace in the draft. Saving or publishing is a separate step.

### Workspace

- Use the top-left buttons to show or hide **Brokers** and **Topic tree**. Drag each panel's right edge or focus it and press ← or → to adjust its width. Double-click to reset. Widths are kept for the current session. On smaller screens, the panels open over the workspace.
- Click the books icon at the bottom of the sidebar and choose **Topics** to save individual MQTT filters or groups. Enter the filters first. A name is optional. When choosing saved topics, search by name or filter, pick one, or choose **Use all** for a group.
- **Broker topics** lists the actual filters as you add them. Picking a topic keeps existing rows and leaves new ones unchecked. Check **Auto** to subscribe on connect. Use **Edit as text** to enter filters in bulk. Newly typed filters default to Auto.
- The list-plus icon beside **Subscriptions** adds saved topics to the current broker without reconnecting. Check a row to subscribe and uncheck to stop. Topics picked from the library stay listed when unchecked. A counter such as `1/4` means one of four topics is active.
- Drag the divider above **Subscriptions** or focus it and use the arrow keys to resize the panel up to half the sidebar. Double-click the divider to reset. Click the heading to collapse or restore it without changing subscriptions.
- **Manual filters** `#` and `/#` stay unchecked on every connection and reconnect. Check the filter to enable it for this session. Adding a star never activates these two filters. Scoped filters such as `factory/#` and `/device/+/status` restore automatically once enabled. Starring a scoped filter also subscribes when connected.
- **Topic tree** shows only topics covered by active subscriptions. Exact subscriptions appear immediately after confirmation. Wildcards show matching topics from the live message index. A topic disappears when its last matching subscription ends.
- **Messages** shows the topic selected in **Topic tree**. The list icon opens recent messages. Pausing this list keeps the latest message and charts live. Use the funnel to filter JSON fields and the wrap icon to toggle long lines. **Raw** shows the original payload.
- **Publish** keeps the draft when switching tabs on the same broker. It subscribes to the target before sending if no active filter covers it. Switching brokers clears the draft and the live view.

### Message storage

Open [**Message storage**](docs/fig/storage.png) using the drive icon at the bottom of the Brokers sidebar. Incoming messages go to plain-text JSONL files. Desktop users can choose **Open folder** to inspect them under the desktop profile's `messages/` directory. The web app uses the browser's origin-private file system (`mqtt-nexus-messages`) in a dedicated worker. It requires HTTPS or localhost and browser support for OPFS and Web Locks.

| Setting | Default | Behavior |
| --- | --- | --- |
| File size | 1 MiB | Counts UTF-8 bytes of complete JSON lines including the newline. Adjustable from 1 to 1024 MiB. |
| Minimum messages | 500 | Each topic rotates independently once **both** thresholds are met. The minimum can be increased. |
| Retention | 7 days | Expired files are removed on startup, hourly and after settings changes. Choose 1–3650 days or turn off automatic deletion. |

The size is a threshold. At 4 KiB per line, a file reaches 1 MiB at 256 messages and closes after 500 messages, at about 1.95 MiB. Small messages can exceed 500 lines per file. An unfinished file can contain fewer lines and is eligible for continued writing after a restart. Expiration uses the last write time, even for unfinished files.

For topic `factory/line/temperature` and broker ID `local`, the relative path is `b-local/factory/line/temperature/messages-<time>-<uuid>.jsonl`. Directory names escape unsafe characters, uppercase letters and empty levels to prevent collisions. Very long levels or suffixes use a digest. Each record retains the original topic, broker ID, receive timestamp in milliseconds, QoS and payload. Payloads that are invalid UTF-8 carry `"encoding":"base64"`. Treat the files as sensitive. Clearing browser site data also removes browser logs.

The live view indexes up to 50,000 recent file offsets, with up to 1,000 per topic and a 4 MiB budget for topic names. **Live rows per topic** controls the display. Each view reads up to 2 MiB at a time or a single larger record. Live search and charts work on this window. **Clear messages** resets the live view. Earlier sessions remain available in their files until expiration.

### Search saved messages

Open **History** to browse saved messages, even while disconnected. Search **Broker** by name or address, including brokers hidden from the sidebar. Changing the history broker clears the topic without affecting your live connection or subscriptions.

Choose a **Topic** to load its messages. Type to narrow the list of up to 50 suggestions, or enter a full topic name and press Enter. Saved topics remain searchable after unsubscribing. Selecting a topic in **Topic tree** fills in both fields for the active broker.

Click the sort arrow to switch between newest and oldest first across pages. Use **From**, **To** and **Search** to filter by local time. Both endpoints are optional and the final second is inclusive. On narrow screens, choose **Date range** to show the fields.

**Auto-refresh** starts off. Turn it on to check for new messages immediately and every three seconds while History is visible. New messages appear at the bottom in ascending order and at the top in descending order. Expand a message to keep it in place during refresh. Each search freezes page boundaries, so updates can temporarily bring the displayed count above the page size. If a burst or a page boundary leaves a gap, choose **Browse latest** and page back through the saved messages.

Choose 10, 20, 50 or 100 records per page. Each read returns up to 2 MiB or one larger record. The app scans the selected topic in 64 KiB blocks, moving forward or backward through the log files. Concurrent browser tabs can write overlapping files, so timestamps can overlap at page boundaries. When the full time range of a completed file is known, the last message includes `"segmentTime":[minMs,maxMs]`. Searches can skip that file by reading just its tail. Older files without this field remain searchable. You can cancel a long search. If a file expires during pagination, rerun the search.

## 🖼️ Screenshots

<div align="center">
	<img src="docs/fig/dashboard.png" alt="MQTT Nexus dashboard with brokers, topic tree, and messages" width="32%">
	<img src="docs/fig/dataview.png" alt="MQTT JSON payload and two live field charts" width="32%">
	<img src="docs/fig/publish.png" alt="MQTT publish message panel" width="32%">
</div>

## Quick Start

The desktop app runs React 19 in the system WebView. Go handles MQTT connections, message storage, configuration, the clipboard and native dialogs. For development, use Go 1.26, Node.js 22.12 or later, npm and the Wails CLI version pinned in [go.mod](go.mod). Check the [platform prerequisites](docs/INSTALL.md) first. Linux builds use GTK 4 and WebKitGTK 6.0.

```bash
go install github.com/wailsapp/wails/v3/cmd/wails3@v3.0.0
npm --prefix frontend ci
wails3 dev
```

Put the Go bin directory on PATH and run commands from the repository root. Use `wails3 dev -port 9246` to change the desktop development port. For the standalone browser version, use `npm --prefix frontend run dev` and open [localhost:3000](http://localhost:3000).

The Wails CLI includes a task runner. For example, `task dev` and `wails3 task dev` both start desktop development. Release previews require [different argument syntax](#publishing) for the two runners.

### Upgrading an existing desktop profile

Close the old application first. The first launch reads the packaged desktop app's saved brokers, subscriptions, favorites, libraries and theme from its local Chromium profile. It saves them in `preferences.json` and leaves the old database in place. Later launches use the new preferences. The app reuses `messages/`, including JSONL history and storage settings. The normal profile locations are listed below.

| Platform | Profile |
| --- | --- |
| Linux | `$XDG_CONFIG_HOME/mqtt-nexus` or `~/.config/mqtt-nexus` |
| macOS | `~/Library/Application Support/mqtt-nexus` |
| Windows | `%APPDATA%\mqtt-nexus` |

Profiles named `MQTT Nexus` and `MQTT-Nexus` are also recognized. For another browser origin or a different machine, use **Export configuration** and **Import configuration** in the Brokers sidebar. Backups, preferences and message logs can contain credentials or other private data. Store them securely.

### Checks

```bash
task lint
task test
go test -race ./...
task test:desktop
```

`task lint` runs TypeScript checks and `go vet`. `task test` runs frontend, packaging and Go tests. The last command needs a graphical session. It opens a Wails window with a temporary profile and a loopback MQTT endpoint, switches theme, loads storage settings, subscribes, publishes, checks live and saved messages and imports a test backup. No external broker is involved.

## Build and distribution

The `task` examples below use the standalone Task CLI.

| Command | Result |
| --- | --- |
| `task run:web` | Start the standalone Vite server |
| `task build:web` | Refresh Wails bindings and compile React into `frontend/dist/` |
| `task build` or `wails3 build` | Build a native app in `bin/` with the compiled React assets embedded |
| `task run` | Launch the existing desktop build from `bin/` |
| `task package` or `wails3 package` | Build the native app and installers in `release/` |
| `task install` | Build and install or update the desktop app for the current user. The aliases `task install:app` and `task update:app` still work. |
| `task release` | Package and upload this checkout. Linux also builds the Windows packages. Append `-- --dry-run` to build without uploading. |
| `task release:all` | Dispatch the GitHub Actions release for Linux, Windows and macOS. Append `-- --dry-run` to preview the request. |
| `task upload -- --dry-run` | Preview release files without contacting GitHub |

Linux packaging produces DEB, RPM and a compressed executable. Use `wails3 package APPIMAGE=true` to add an AppImage. On Windows, packaging builds a portable executable and an NSIS installer. On macOS it creates an app bundle, ZIP and DMG. See [installation instructions](docs/INSTALL.md) for signing and build tools.

### Application version

Set `version` in [version.yaml](version.yaml) at the repository root. Use `major.minor.patch` without the `v` prefix. This single value drives the desktop updater, native package metadata, asset names and default release tag. Check the source version with `task version`. On Linux, run `bin/mqtt-nexus --version` after `task build` to check the embedded value.

### In-app updates

In a packaged or `task install` build, click **Check for updates** at the bottom of the Brokers sidebar. Review the latest stable GitHub release and choose **Download and install**. You can hide the progress dialog while the download runs. After installation, quit MQTT Nexus completely and reopen it. To install a local checkout instead, close the app and run `task install`.

Publish the matching update assets with each release. Linux local and standalone builds use the `.gz` executable, Windows uses the portable `.exe`, and macOS uses the signed app in the `.zip`. Linux system installs require a matching DEB or RPM and system authorization. AppImage users need the matching AppImage. Downloads must match the size and SHA-256 digest supplied by GitHub. Desktop errors are logged to `~/.mqtt-nexus/main.log`.

On Linux, `task install` links `~/.local/bin/mqtt-nexus` to the installed app. Keep `~/.local/bin` ahead of `/usr/bin` in `PATH`. If Bash still opens an older copy, run `hash -r` and check `command -v mqtt-nexus`.

### Publishing

**Before previewing a release**, check which runner you are using. Wails 3.0.0 ignores arguments after `--`, which can start a real upload. Use `task release -- --dry-run` with the standalone Task CLI. With Wails, use `wails3 task release CLI_ARGS=--dry-run`. The same distinction applies to `release:all` and `upload`.

Use an authenticated GitHub CLI and push the intended commit before releasing. Both release tasks target `v<version>`, include `SHA256SUMS` and refuse to replace a tag pointing at another commit. Local packages are saved to `release/v<version>/`. The cloud task returns after dispatch. Follow the run in GitHub Actions. See the [release commands](docs/QUICK_REFERENCE.md#发布) for platform details.

`task upload` still uploads existing packages from the root of `release/` and replaces matching assets. Ordinary build and installation commands do not publish.

---

## Protocol Support

| Protocol | Port | Security | Environment | Use Case |
|----------|------|----------|-------------|----------|
| `mqtt://` | 1883 | ❌ None | Desktop only | LAN development |
| `mqtts://` | 8883 | ✅ TLS/SSL | Desktop only | Production secure |
| `ws://` | 8083 | ❌ None | All | Web development |
| `wss://` | 8084 | ✅ TLS/SSL | All | Production web |

### Public Broker Examples

**EMQX Public Broker:**
- mqtt://broker.emqx.io:1883
- mqtts://broker.emqx.io:8883
- ws://broker.emqx.io:8083/mqtt
- wss://broker.emqx.io:8084/mqtt

**HiveMQ Public Broker:**
- mqtt://broker.hivemq.com:1883
- ws://broker.hivemq.com:8000/mqtt

---

## Documentation

- **[Installation Guide](docs/INSTALL.md)** - Installation and troubleshooting
- **[Online Installation Guide](docs/ONLINE_INSTALL.md)** - Online installation options
- **[Windows Installation Guide](docs/WINDOWS_INSTALL.md)** - Windows-specific instructions
- **[Quick Reference](docs/QUICK_REFERENCE.md)** - Common commands and configuration

## Project structure

| Path | Responsibility |
| --- | --- |
| `main.go`, `assets_*.go` | Wails window, application lifecycle and frontend asset delivery |
| `version.yaml`, `internal/appinfo/` | Application version and shared metadata reader |
| `Taskfile.yml`, `build/` | Wails configuration, common tasks and platform-specific packaging assets |
| `internal/desktop/`, `frontend/src/lib/desktop.ts` | Go service, Wails calls and session events |
| `internal/mqttclient/` | Eclipse Paho Go client, reconnects, command acknowledgements and batched recording |
| `internal/storage/` | Native JSONL store, live index, history search and retention |
| `internal/profile/` | Desktop preference persistence and legacy import |
| `frontend/src/`, `frontend/shared/` | React, TypeScript, Tailwind CSS, shared types and browser MQTT.js worker storage |
| `frontend/bindings/` | Generated Wails TypeScript bindings. Regenerate with `wails3 generate bindings -b -ts -i -noevents` and commit the output after Go API changes. |
| `scripts/` | Local installation, packaging and release tooling |
| `frontend/tests/`, `scripts/tests/` | Frontend and packaging tests |

## 🤝 Contributing

Issues and Pull Requests are welcome!

## 📄 License

MIT License

---

<div align="center">

**Built with React, Go, Wails 3 and MQTT**

</div>
