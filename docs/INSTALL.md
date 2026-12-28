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
npm --prefix frontend ci
```

文中的命令从仓库根目录运行。`wails3 task version` 显示根目录 [version.yaml](../version.yaml) 中的应用版本，`wails3 version` 显示 CLI 版本。

## 安装到当前用户

关闭正在运行的 MQTT Nexus，然后在仓库根目录执行以下命令。

```bash
task install
```

首次执行会从当前工作区构建并安装桌面版。再次执行会更新程序和快捷方式，保留配置与消息文件。更新仅替换带本地安装标记的应用，包括旧版 `task install:app` 安装的副本。

`task install:app` 和 `task update:app` 仍可使用。未单独安装 Task 时，可执行 `wails3 task install` 或 `node scripts/install-app.mjs`。

| 系统 | 默认安装路径 | 启动位置 |
| --- | --- | --- |
| Linux | `$XDG_DATA_HOME/mqtt-nexus/app`，默认在 `~/.local/share` 下 | 应用菜单或终端执行 `mqtt-nexus` |
| macOS | `~/Applications/MQTT Nexus.app` | 用户的应用程序目录 |
| Windows | `%LOCALAPPDATA%\Programs\mqtt-nexus-local` | 开始菜单中的 MQTT Nexus (Local) |

Linux 下，`task install` 会创建 `~/.local/bin/mqtt-nexus`，链接到本次安装的程序。后续更新沿用这个链接。安装程序会保留系统包和 Shell 配置，遇到同名的其他文件或链接时会停止并提示冲突。

如果当前终端仍启动旧版，在 Bash 中运行 `hash -r` 清除缓存，再用 `command -v mqtt-nexus` 检查路径。如果结果仍指向系统目录或找不到命令，执行 `export PATH="$HOME/.local/bin:$PATH"`，并将这行加入 Shell 启动文件。

也可以直接运行 `./scripts/install.sh` 或 `scripts\install.bat`。脚本先执行 `npm --prefix frontend ci`，再安装桌面版。传入 `--web` 可仅构建网页，传入 `--skip-build` 可仅安装前端依赖。

首次启动前请退出旧版本。桌面版沿用应用配置目录中的 `messages/`，并在首次读取时从旧版本的本地存储导入已保存的配置。新配置文件为 `preferences.json`，可能包含明文连接凭据，备份和分享时请留意。

## 应用内更新

发行版和 `task install` 安装版启动时会在后台检查 GitHub 上的最新稳定版。没有待处理的更新时，每 6 小时检查一次。发现可安装的版本后，**Brokers** 侧栏底部的显示器图标会出现圆点。也可以点击该图标（**Check for updates**）手动检查。

核对版本号和下载大小后，点击 **Update in background**，窗口会自动收起。下载、校验和安装期间可以继续使用应用，点击同一图标可查看进度。下载期间请保持应用运行，退出会取消下载。安装成功后完全退出并重新打开应用，新版本才会生效。失败时可点击图标查看原因并重试。

更新程序会核对系统、架构、文件大小和 GitHub 提供的 SHA-256 校验值。Linux 系统包安装需要通过系统授权，取消授权后可以重试。源码开发模式不提供应用内更新。要安装工作区内尚未发布的代码，请关闭应用并运行 `task install`。

## 运行与打包

```bash
wails3 dev       # 桌面开发模式
wails3 build     # 生成独立程序
wails3 task run  # 启动已构建的程序
wails3 package   # 生成发行包
```

构建和打包都会刷新 `frontend/bindings/`，编译 React 并将 `frontend/dist/` 嵌入 Go 程序。只开发网页时，用 `npm --prefix frontend run dev` 启动 Vite，用 `npm --prefix frontend run build` 构建网页。

| 系统 | 独立程序（`bin/`） | 发行包（`release/`） |
| --- | --- | --- |
| Linux | `mqtt-nexus` | DEB、RPM、单文件更新包 `.gz`，另可选 AppImage |
| macOS | `MQTT Nexus.app` | ZIP、DMG |
| Windows | `mqtt-nexus.exe` | 便携版 EXE、NSIS 安装程序 |

如需 Linux AppImage，在 Linux 上执行 `wails3 package APPIMAGE=true`。Wails 会额外下载 linuxdeploy。macOS 本地构建使用临时签名，公开发布前需自行处理正式签名和公证。

## 常见问题

### Ubuntu 下点击图标无响应，终端提示 `bwrap: setting up uid map: Permission denied`

Ubuntu 24.04 的 [AppArmor 用户命名空间限制](https://documentation.ubuntu.com/release-notes/24.04/) 可能阻止 WebKitGTK 启动沙箱。如果随后出现 `Failed to fully launch dbus-proxy`，请用桌面用户在仓库根目录执行以下命令。

```bash
bash scripts/install-apparmor.sh --print
bash scripts/install-apparmor.sh
```

第一条预览规则，第二条请求系统管理员认证并加载规则。默认处理 `task install` 的安装路径。仅使用系统包时在命令末尾加 `--system`，两份都要启用时加 `--both`。重新启动应用即可，无需重启系统。

规则仅为选定的可执行文件路径授予 `userns` 权限，保留 WebKit 沙箱和系统全局限制。替换同一路径的文件会继承权限，请确保安装目录只允许可信用户写入。

### 其他问题

- 找不到 `wails3` 时，检查 `go env GOBIN GOPATH` 和 PATH。GOBIN 为空时，默认可执行文件目录是 GOPATH 下的 bin。
- Linux 无法编译时，用 `pkg-config --modversion gtk4 webkitgtk-6.0 x11` 检查系统依赖。
- 本地更新提示目录或快捷方式不受管理时，先检查冲突位置。安装程序会保留无法确认归属的文件。
- 开发服务器端口冲突时，使用 `WAILS_VITE_PORT` 设置桌面开发端口。独立网页使用 `VITE_APP_DEFAULT_PORT`，默认 3000。
- 提示缺少更新文件时，检查对应版本是否已发布本机架构所需的文件。Linux 本地安装使用 `.gz`，系统包使用 DEB 或 RPM，AppImage 使用同格式文件。Windows 使用便携版 EXE，macOS 使用 ZIP。
