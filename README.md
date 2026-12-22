# MQTT Nexus - MQTT Desktop Client 🚀

<div align="center">

[![Electron](https://img.shields.io/badge/Electron-Desktop-47848F?style=flat&logo=electron)](https://www.electronjs.org/)
[![React](https://img.shields.io/badge/React-19-61dafb?style=flat&logo=react)](https://reactjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?style=flat&logo=typescript)](https://www.typescriptlang.org/)
[![MQTT](https://img.shields.io/badge/MQTT-All_Protocols-CC0000?style=flat&logo=mqtt)](https://mqtt.org/)

**Cross-platform MQTT client for inspecting, comparing and publishing messages**

[Features](#features) • [Quick Start](#quick-start) • [Protocols](#protocol-support) • [Documentation](#documentation)

</div>

---

## ✨ Features

### 🔌 Complete MQTT Protocol Support

- ✅ **mqtt://** - TCP protocol for native connections (Electron only)
- ✅ **mqtts://** - TLS/SSL encrypted TCP (Electron only)
- ✅ **ws://** - WebSocket protocol for browser compatibility
- ✅ **wss://** - Secure WebSocket for encrypted web connections

> **Note**: Browser environment only supports `ws://` and `wss://`. For full MQTT protocol support, use the Electron desktop app.

### Workspace

- Use the two buttons at the top left to show or hide **Brokers** and **Topic tree**. On smaller screens, the panels open over the workspace.
- **Subscriptions** shows confirmed filters and favorites. Use the checkbox to subscribe or unsubscribe. A star saves a favorite and subscribes when connected. Removing the star keeps the subscription active.
- **All topics** shows messages from all subscriptions. Select a topic to compare payloads, filter JSON fields, monitor charts or generate data structures. Pausing the **Recent** panel keeps the latest message and charts live.
- **Publish** keeps the draft when switching tabs on the same broker. It subscribes to the target before sending if no active filter covers it. Switching brokers clears the draft and the live view.

### Message storage

Open [**Message storage**](docs/fig/storage.png) using the drive icon at the bottom of the Brokers sidebar. Incoming messages go to plain-text JSONL files. Desktop users can choose **Open folder** to inspect them under the application's `userData/messages` directory. The web app uses the browser's origin-private file system (`mqtt-nexus-messages`) in a dedicated worker. It requires HTTPS or localhost and browser support for OPFS and Web Locks.

| Setting | Default | Behavior |
| --- | --- | --- |
| File size | 1 MiB | Counts UTF-8 bytes of complete JSON lines including the newline. Adjustable from 1 to 1024 MiB. |
| Minimum messages | 500 | Each topic rotates independently once **both** thresholds are met. The minimum can be increased. |
| Retention | 7 days | Expired files are removed on startup, hourly and after settings changes. Choose 1–3650 days or turn off automatic deletion. |

The size is a threshold. At 4 KiB per line, a file reaches 1 MiB at 256 messages and closes after 500 messages, at about 1.95 MiB. Small messages can exceed 500 lines per file. An unfinished file can contain fewer lines and is eligible for continued writing after a restart. Expiration uses the last write time, even for unfinished files.

For topic `factory/line/temperature` and broker ID `local`, the relative path is `b-local/factory/line/temperature/messages-<time>-<uuid>.jsonl`. Directory names escape unsafe characters, uppercase letters and empty levels to prevent collisions. Very long levels or suffixes use a digest. Each record retains the original topic, broker ID, receive timestamp in milliseconds, QoS and payload. Payloads that are invalid UTF-8 carry `"encoding":"base64"`. Treat the files as sensitive. Clearing browser site data also removes browser logs.

The live view indexes up to 50,000 recent file offsets, with up to 1,000 per topic and a 4 MiB budget for topic names. **Live rows per topic** controls the display. **All topics** shows at most 500 recent records. Each view reads up to 2 MiB at a time or a single larger record. Live search and charts work on this window. **Clear messages** resets the live view. Earlier sessions remain available in their files until expiration.

### Search saved messages

Open [**History**](docs/fig/history.png) with or without a broker connection. Choose a saved broker, select a topic from disk or enter its exact name, and choose **Search**. A selected live topic is filled in automatically. The **From** and **To** fields use local time, include the entire final second, and can be left open. Wildcards are only supported for subscriptions.

The arrows page through the most recently written files first, reading each file backwards. Concurrent browser tabs may write overlapping files, so timestamps can overlap at file boundaries. A search freezes the current file lengths. Search again to see messages received since then.

Choose 10, 20, 50 or 100 records per page. The display budget is 2 MiB or one larger record. A query keeps the current page and byte offsets for navigation. It reads the selected topic in 64 KiB blocks. When the full time range of a completed file is known, the last message includes `"segmentTime":[minMs,maxMs]`. Searches can skip that file by reading just its tail. Older files without this field remain searchable. You can cancel a long search. If a file expires during pagination, rerun the search.

## 🖼️ Screenshots

<div align="center">
	<img src="docs/fig/dashboard.png" alt="MQTT Nexus dashboard with brokers, topic tree, and messages" width="32%">
	<img src="docs/fig/dataview.png" alt="MQTT JSON payload and two live field charts" width="32%">
	<img src="docs/fig/publish.png" alt="MQTT publish message panel" width="32%">
</div>

## 🚀 Quick Start

### Prerequisites

- Node.js >= 18.x
- npm >= 9.x

### One-Click Installation

####  Online Installation (Recommended)

Install directly without cloning the repository:

**Linux/macOS:**
```bash
# Install from main branch
curl -fsSL https://raw.githubusercontent.com/swkings/MQTT-Nexus/main/scripts/install-online.sh | bash

# Or using wget
wget -qO- https://raw.githubusercontent.com/swkings/MQTT-Nexus/main/scripts/install-online.sh | bash
```

**Windows (PowerShell):**
```powershell
# Install from main branch (PowerShell 5.1+ or PowerShell 7+)
powershell -Command "iwr -UseBasicParsing https://raw.githubusercontent.com/swkings/MQTT-Nexus/main/scripts/install-online.ps1 | iex"

# Or download and run manually
# 1. Download the script
iwr -UseBasicParsing https://raw.githubusercontent.com/swkings/MQTT-Nexus/main/scripts/install-online.ps1 -OutFile install-online.ps1

# 2. Run the script
.\install-online.ps1
```

**Note**: The `.bat` version is for CMD only. For PowerShell, use the `.ps1` version.

#### Clone and Install

**Linux/macOS:**
```bash
# Clone the repository
git clone https://github.com/swkings/MQTT-Nexus.git
cd MQTT-Nexus

# Run the installation script
chmod +x scripts/install.sh
./scripts/install.sh

# Options:
# ./scripts/install.sh --skip-build   # Only install dependencies
# ./scripts/install.sh --no-electron  # Build web version only
```

**Windows:**
```bash
scripts\install.bat
```

#### Install or update the current checkout

With [Task](https://taskfile.dev/) installed, close the local app and run one of these commands from the repository root.

```bash
task install:app
task update:app
```

Both commands build the current working tree and replace the user-level app managed by this task. They leave broker settings, message files and system packages in place. Linux uses `$XDG_DATA_HOME/mqtt-nexus/app` (default `~/.local/share/mqtt-nexus/app`), macOS uses `~/Applications/MQTT Nexus.app`, and Windows uses `%LOCALAPPDATA%\Programs\mqtt-nexus-local`. Launch from the applications menu on Linux, Applications on macOS or the Start menu on Windows.

Local builds use `task update:app` for updates. Launching the desktop app again focuses the existing window for that user profile.

#### Manual Installation

```bash
# Install dependencies
npm install

# Build the application
npm run build
```

### Development

#### Option 1: Electron Desktop App (Recommended)

Run in Electron desktop mode with full MQTT protocol support:

```bash
npm run electron:dev
```

This launches both the Vite dev server and Electron window.

#### Option 2: Web Browser Mode

Run in browser mode (WebSocket protocols only):

```bash
npm run dev
```

Then visit http://localhost:3000

### Checks

Run the unit tests with Node 18.19+ or a recent LTS release. The Electron check uses an isolated profile and a hidden desktop window.

```bash
npm run lint
npm test
bash scripts/verify-theme.sh
```

---

## 📦 Build & Distribution

Run the common repository tasks with [go-task](https://taskfile.dev/):

```bash
task lint
task run
task build
task upload
```

### Build for Current Platform

```bash
npm run electron:build
```

### Build for Specific Platforms

```bash
# Windows
npm run electron:build:win

# macOS
npm run electron:build:mac

# Linux
npm run electron:build:linux
```

Build artifacts will be in the `release/` directory.

After building packages, upload them to GitHub Releases. The script creates the release with generated notes if it does not exist:

```bash
npm run release:upload
```

By default, it uses the version in `package.json` and uploads matching packages and updater metadata from `release/`. Select another version or tag and specific files with:

```bash
npm run release:upload -- --version 1.1.6 --tag v1.1.6 --files "release/MQTT Nexus-1.1.6.AppImage" release/latest-linux.yml
```

It requires GitHub CLI (`gh`) to be installed and authenticated with permission to create releases and upload assets. The release tag must identify the source commit; if GitHub CLI creates a missing tag, it uses the repository's default branch. Preview file selection without contacting GitHub with `npm run release:upload -- --version 1.1.6 --files "release/MQTT Nexus-1.1.6.AppImage" --dry-run`.

### Releases and Updates

Build each platform package locally with the commands above. Local builds do not publish automatically. To release them, run `npm run release:upload` or attach files manually on the [GitHub Releases](https://github.com/Swkings/MQTT-Nexus/releases) page.

Attach the generated `latest*.yml` and `*.blockmap` files alongside the installers so the Windows NSIS installer and Linux AppImage can find updates. macOS automatic updates require signed application builds. The Windows portable build and Linux `.deb`/`.rpm` packages must be updated manually; checking from a Linux package first compares the installed version with the latest GitHub Release, then opens the download page only when a newer version is available. Locally generated `.pkg` files can also be attached to the release.

Runtime error logs are written to `~/.mqtt-nexus/main.log`.

---

## 🔌 Protocol Support

| Protocol | Port | Security | Environment | Use Case |
|----------|------|----------|-------------|----------|
| `mqtt://` | 1883 | ❌ None | Electron Only | LAN development |
| `mqtts://` | 8883 | ✅ TLS/SSL | Electron Only | Production secure |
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

## 📚 Documentation

- **[Installation Guide](docs/INSTALL.md)** - Installation and troubleshooting
- **[Online Installation Guide](docs/ONLINE_INSTALL.md)** - Online installation options
- **[Windows Installation Guide](docs/WINDOWS_INSTALL.md)** - Windows-specific instructions
- **[Quick Reference](docs/QUICK_REFERENCE.md)** - Common commands and configuration
- **[AI Studio App](https://ai.studio/apps/9135169b-d016-48af-b698-76e4e67fece04)** - View in AI Studio

---

## 🛠️ Tech Stack

- **Frontend**: React 19 + TypeScript
- **Build Tool**: Vite 6
- **Styling**: Tailwind CSS 4
- **MQTT Client**: MQTT.js 5
- **Desktop**: Electron 35
- **Icons**: Lucide React
- **AI**: Google Gemini API

---

## 📁 Project Structure

```
MQTT-Nexus/
├── electron/              # Electron main process
│   ├── main.ts           # Main entry point
│   └── preload.ts        # Preload script
├── src/                  # React frontend
│   ├── components/       # UI components
│   ├── hooks/            # Custom hooks (useMqtt)
│   ├── lib/              # Utilities
│   └── types.ts          # Type definitions
├── dist/                 # Vite build output
├── dist-electron/        # Electron build output
├── release/              # Packaged applications
└── package.json          # Project configuration
```

---

## 🔐 Security Best Practices

1. **Use Encrypted Protocols**: Always prefer `mqtts://` or `wss://` in production
2. **Enable Authentication**: Configure username/password for brokers
3. **Verify Certificates**: Validate TLS certificates for secure connections
4. **Protect API Keys**: Never commit `.env.local` to version control

---

## 🤝 Contributing

Issues and Pull Requests are welcome!

## 📄 License

MIT License

---

<div align="center">

**Built with ❤️ using React, Electron, and MQTT**

</div>
