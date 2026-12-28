# MQTT Nexus 快速参考

先按[安装指南](INSTALL.md)配置环境，在仓库根目录运行命令。下表中 `task` 指独立的 Task CLI。Wails 自带的任务运行器也能执行开发和构建任务，例如 `wails3 task install`。两者的[发布预演参数](#发布)写法不同。

| 操作 | Task | 其他入口或输出 |
| --- | --- | --- |
| 安装前端依赖 | `task common:install:frontend:deps` | `npm --prefix frontend ci` |
| 查看应用版本 | `task version` | 读取根目录 [version.yaml](../version.yaml) |
| 启动桌面开发模式 | `task dev` 或 `task run:app` | `wails3 dev` |
| 启动独立网页 | `task run:web` | `npm --prefix frontend run dev` |
| 刷新绑定并构建前端 | `task build:web` | 输出到 `frontend/dist/` |
| 构建桌面程序 | `task build` | `wails3 build`，输出到 `bin/` |
| 启动已构建的桌面程序 | `task run` | 运行 `bin/` 中的程序 |
| 构建发行包 | `task package` 或 `task build:app` | `wails3 package`，输出到 `release/` |
| 安装或更新当前用户的桌面版 | `task install` | `node scripts/install-app.mjs` |
| 本机打包并上传 | `task release` | `node scripts/release.mjs` |
| 云端三平台打包并上传 | `task release:all` | `node scripts/release.mjs --all` |
| 预览已有发布文件 | `task upload -- --dry-run` | `node scripts/publish-release.mjs --dry-run` |
| 上传发布文件 | `task upload` | `node scripts/publish-release.mjs` |

更新前请退出应用。`task install:app` 和 `task update:app` 都是 `task install` 的别名。

桌面版会在后台检查稳定版。点击侧栏底部的 **Check for updates**，确认版本后选择 **Update in background**。更新期间可继续使用应用，点击同一图标查看进度。收到安装成功提示后退出并重新打开应用。

`task build:app:linux` 和 `task build:app:mac` 在对应系统上运行。`task build:app:win` 优先使用 PATH 中的 `makensis`。Debian/Ubuntu 缺少 NSIS 时，脚本会通过 APT 下载并解压到临时目录。更多细节见 [Windows 安装指南](WINDOWS_INSTALL.md)。

## 侧栏与订阅

- 点击顶部 **Brokers** 管理环境，勾选要在侧栏展示的连接。进入 **Configuration** 可编辑 JSON，点击预览中的连接跳到对应配置，点击语法错误旁的定位图标跳到出错位置。
- 拖动 **Brokers** 或 **Topic tree** 的右边缘可分别调整宽度，聚焦分隔条后也可按 ←、→ 调整。双击恢复默认宽度。宽度在本次运行期间保留。
- 点击左栏 **Subscriptions** 的标题可折叠或展开。拖动上沿或聚焦后按 ↑、↓ 调整高度，最多占左栏的一半。双击分隔条恢复默认高度。
- 点击侧栏底部的书本图标，进入 **Topics** 保存常用 Topic，可选填名称。选择时可以按名称或 Topic 搜索，点选单条，也可以用 **Use all** 选择整组。
- 新建或编辑 Broker 时，选中的 Topic 会追加到 **Broker topics**，已有条目不会被覆盖。勾选 **Auto** 可在连接时自动订阅。通过 **Edit as text** 批量输入的新条目默认开启 Auto。
- 点击 **Subscriptions** 右侧的列表加号图标选择已保存的 Topic，再勾选对应行进行订阅。取消勾选会停止订阅并保留该行。计数 `1/4` 表示 4 个 Topic 中已订阅 1 个。
- 普通 Topic 启用后会在下次连接时自动恢复。`#` 和 `/#` 每次连接都需要手动开启，收藏也不会开启这两项。

## 消息与历史

- 在 Broker 配置和 **Publish** 消息输入框中，点击 `{}` 图标或按 **Alt+Shift+F** 可用两个空格缩进 JSON。格式化只调整草稿中的空白字符，不会自动保存或发送。
- 在 **Messages** 中，点击列表图标查看最近消息，点击漏斗筛选 JSON 字段。消息和生成代码都支持切换长行折行。**Raw** 显示原文。
- **Topic tree** 只展示当前已订阅的 Topic。精确订阅在确认后立即显示，通配符订阅展示实时消息中匹配的 Topic。取消订阅后，其他订阅仍覆盖的 Topic 会保留。点选 Topic 可在 **Messages** 查看消息，并自动填入 **History** 的两个选择框。
- **History** 支持离线查询。按名称或地址搜索 **Broker**，包括侧栏隐藏的连接。切换查询的 Broker 会清空 Topic，不影响实时连接和订阅。
- 在 **Topic** 中搜索并选择具体路径，或输入完整路径后按 Enter。候选列表最多显示 50 项，输入关键词可继续查找，包括已取消订阅的历史 Topic。
- 点击排序箭头切换时间升序和降序。设置时间后点击 **Search** 查询，窄屏下先展开 **Date range**。
- **Auto-refresh** 默认关闭。开启后立即检查新消息，每 3 秒刷新一次，隐藏页面时暂停。展开记录可保持阅读位置，顺序时新消息追加在底部，逆序时插入顶部。
- 刷新时保留当前页，显示条数可能暂时超过每页设置。若新消息与当前页之间有未展示的记录，可点击 **Browse latest** 从最新记录开始翻页。

## 验证

```bash
task lint
task test
go test -race ./...
task test:desktop
```

`task lint` 检查 TypeScript 类型并运行 `go vet`，`task test` 覆盖前端、安装发布脚本和 Go 测试。桌面冒烟测试需要可用的图形环境。独立网页使用 `ws://` 和 `wss://`，桌面版还支持 `mqtt://` 和 `mqtts://`。

## 发布

应用版本只在仓库根目录的 `version.yaml` 中维护。将 `version` 设为不带 `v` 前缀的 `主版本.次版本.修订号`，用 `task version` 确认。Linux 上执行 `task build` 后，可用 `bin/mqtt-nexus --version` 核对程序内嵌的版本。

**预演前请确认使用的运行器。** Wails 3.0.0 的 `wails3 task` 会忽略 `--` 后的参数，可能导致实际发布。请按下表选择命令。

| 预演操作 | 独立 Task CLI | Wails CLI |
| --- | --- | --- |
| 本机打包，上传前停止 | `task release -- --dry-run` | `wails3 task release CLI_ARGS=--dry-run` |
| 查看云端发布请求 | `task release:all -- --dry-run` | `wails3 task release:all CLI_ARGS=--dry-run` |
| 查看将上传的文件 | `task upload -- --dry-run` | `wails3 task upload CLI_ARGS=--dry-run` |

实际发布前先用 `gh auth login` 登录，并将要发布的提交推送到 GitHub。下列命令按需任选一条，均以 `v<版本>` 为标签，向 `Swkings/MQTT-Nexus` 上传本次产物及 `SHA256SUMS`。同名文件会被替换。已有标签指向其他提交时会停止。命令不会自动提交或推送分支。

```bash
task release      # 本机打包并上传
task release:all  # 触发 GitHub Actions 三平台发布
```

- **本机**使用当前工作区，在 `release/v<版本>/` 保存发行包。Linux 默认生成 DEB、RPM、GZ、AppImage 及 Windows 安装版和便携版，Windows 和 macOS 只构建各自平台的包。
- **AppImage** 默认联网下载构建工具。可将 `LINUXDEPLOY_APPIMAGE` 设为本地 linuxdeploy AppImage 路径以复用工具，或执行 `task release -- --no-appimage` 跳过该格式。
- **云端**使用当前分支或标签对应的远端提交。首次使用前需将新版工作流推送到 GitHub。命令提交构建请求后返回，在 Actions 查看进度。Linux amd64、Windows amd64、macOS arm64 全部构建和检查通过后统一上传。macOS 使用临时签名，未公证。

### 单独上传已有文件

发布脚本从 `release/` 根目录选取当前版本的桌面发行包。使用 GitHub CLI 登录后再执行上传。目标 Release 不存在时会自动创建，同名文件会被覆盖。发布前可通过 `--version`、`--tag`、`--files` 和 `--dry-run` 检查选中的文件。

```bash
version=$(task version)
task upload -- --version "$version" --tag "v$version" --dry-run
```
