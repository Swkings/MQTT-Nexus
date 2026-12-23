# MQTT Nexus 安装指南

桌面版采用 Wails 3、Go 和 React。桌面版可使用 MQTT TCP、TLS 和 WebSocket。独立网页版只支持 WebSocket。

## 从源码准备环境

前端建议安装 Node.js 22.12 或更高版本和 npm。桌面版还需 Go 1.26、Wails CLI 以及当前系统的构建依赖。

| 系统 | 桌面构建环境 |
| --- | --- |
| Linux | C 编译器、pkg-config、GTK 4、WebKitGTK 6.0 和 X11 开发包 |
| macOS | Xcode Command Line Tools |
| Windows | WebView2 Runtime，生成安装程序时另需 NSIS，参阅 [Windows 安装指南](WINDOWS_INSTALL.md) |

Ubuntu 24.04 可使用以下命令安装系统依赖。

```bash
sudo apt-get update
sudo apt-get install -y build-essential pkg-config libgtk-4-dev libwebkitgtk-6.0-dev libx11-dev
```

在项目根目录执行以下命令。请将 Go 的 bin 目录加入 PATH。后续升级时，Wails CLI 的版本应与 go.mod 一致。

```bash
go install github.com/wailsapp/wails/v3/cmd/wails3@v3.0.0
wails3 version
npm ci
```

## 安装到当前用户

关闭正在运行的 MQTT Nexus，然后在仓库根目录执行以下命令。

```bash
task install
```

首次执行会从当前工作区构建并安装桌面版。再次执行会更新程序和快捷方式，保留配置与消息文件。更新仅替换带本地安装标记的应用，包括旧版 `task install:app` 安装的副本。

`task install:app` 和 `task update:app` 仍可使用。未安装 Task 时，可直接执行 `node scripts/install-app.js`。

| 系统 | 默认安装路径 | 启动位置 |
| --- | --- | --- |
| Linux | `$XDG_DATA_HOME/mqtt-nexus/app`，默认在 `~/.local/share` 下 | 应用菜单或终端执行 `mqtt-nexus` |
| macOS | `~/Applications/MQTT Nexus.app` | 用户的应用程序目录 |
| Windows | `%LOCALAPPDATA%\Programs\mqtt-nexus-local` | 开始菜单中的 MQTT Nexus (Local) |

Linux 下，`task install` 会创建 `~/.local/bin/mqtt-nexus`，链接到本次安装的程序。后续更新沿用这个链接。安装程序会保留系统包和 Shell 配置，遇到同名的其他文件或链接时会停止并提示冲突。

如果当前终端仍启动旧版，在 Bash 中运行 `hash -r` 清除缓存，再用 `command -v mqtt-nexus` 检查路径。如果结果仍指向系统目录或找不到命令，执行 `export PATH="$HOME/.local/bin:$PATH"`，并将这行加入 Shell 启动文件。

也可以直接运行 `./scripts/install.sh` 或 `scripts\install.bat`。脚本先执行 `npm ci`，再安装桌面版。传入 `--web` 可仅构建网页，传入 `--skip-build` 可仅安装前端依赖。

首次启动前请退出旧版本。桌面版沿用应用配置目录中的 `messages/`，并在首次读取时从旧版本的本地存储导入已保存的配置。新配置文件为 `preferences.json`，可能包含明文连接凭据，备份和分享时请留意。

## 运行与打包

```bash
npm run desktop:dev
npm run desktop:build
npm run desktop:package
```

三条命令分别用于开发、生成独立程序和生成发行包。后两条都会先构建 React 页面，然后将页面嵌入 Go 程序。输出在 `release/` 下。

| 系统 | 独立程序 | 发行包 |
| --- | --- | --- |
| Linux | `mqtt-nexus` | DEB、RPM，另可选 AppImage |
| macOS | `MQTT Nexus.app` | ZIP、DMG |
| Windows | `MQTT-Nexus-Portable-<版本>-<架构>.exe` | NSIS 安装程序 |

如需 Linux AppImage，在 Linux 上执行 `npm run desktop:package -- --appimage`。Wails 会额外下载 linuxdeploy。macOS 本地构建使用临时签名，公开发布前需自行处理正式签名和公证。

## 常见问题

- 找不到 `wails3` 时，检查 `go env GOBIN GOPATH` 和 PATH。GOBIN 为空时，默认可执行文件目录是 GOPATH 下的 bin。
- Linux 无法编译时，用 `pkg-config --modversion gtk4 webkitgtk-6.0 x11` 检查系统依赖。
- 本地更新提示目录或快捷方式不受管理时，先检查冲突位置。安装程序会保留无法确认归属的文件。
- 开发服务器端口冲突时，使用 `WAILS_VITE_PORT` 设置桌面开发端口。独立网页使用 `VITE_APP_DEFAULT_PORT`，默认 3000。
- 打包版检查到新版本后会打开下载页面。通过本地源码安装的用户请在更新工作区后重新执行 `task install`。
