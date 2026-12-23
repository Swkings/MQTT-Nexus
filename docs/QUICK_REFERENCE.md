# MQTT Nexus 快速参考

先按[安装指南](INSTALL.md)配置环境，在仓库根目录运行命令。

| 操作 | npm 或 Node | Task / Wails |
| --- | --- | --- |
| 安装前端依赖 | `npm ci` | |
| 启动桌面开发模式 | `npm run desktop:dev` | `task run:app` 或 `wails3 dev` |
| 启动独立网页 | `npm run dev` | `task run` |
| 构建前端 | `npm run build` | `task build:web` |
| 构建桌面程序 | `npm run desktop:build` | `task build` 或 `wails3 build` |
| 构建发行包 | `npm run desktop:package` | `task build:app` 或 `wails3 package` |
| 安装或更新当前用户的桌面版 | `node scripts/install-app.js` | `task install` |
| 本机打包并上传 | `node scripts/release.js` | `task release` |
| 云端三平台打包并上传 | `node scripts/release.js --all` | `task release:all` |
| 预览已有发布文件 | `npm run release:upload -- --dry-run` | `task upload -- --dry-run` |
| 上传发布文件 | `npm run release:upload` | `task upload` |

更新前请退出应用。`task install:app` 和 `task update:app` 都是 `task install` 的别名。

更新到已发布的稳定版时，点击侧栏底部的 **Check for updates**，选择 **Download and install**。安装完成后退出并重新打开应用。

`task build:app:linux` 和 `task build:app:mac` 在对应系统上运行。`task build:app:win` 优先使用 PATH 中的 `makensis`。Debian/Ubuntu 缺少 NSIS 时，脚本会通过 APT 下载并解压到临时目录。更多细节见 [Windows 安装指南](WINDOWS_INSTALL.md)。

## 订阅

- 点击左栏 **Subscriptions** 的标题可折叠或展开。拖动上沿或聚焦后按 ↑、↓ 调整高度，最多占左栏的一半。双击分隔条恢复默认高度。
- 新建或编辑 Broker 时，在 **Default topic subscriptions** 旁选择模板即可回填。可继续修改过滤器，保存 Broker 后生效，原模板保留。
- 在 **Subscriptions → Templates** 选择模板，点击 **Add subscriptions** 去重追加，保留当前连接和实时消息。选择 **Replace** 会替换订阅列表，已连接时会重连并清空实时视图，磁盘历史保留。离线时保存的订阅下次连接生效。
- 新建模板时直接填写过滤器，或用 **Load current filters** 载入已有过滤器。输入名称并点击 **Save template**。在 **Library → Topic templates** 编辑已保存的模板。
- `#` 和 `/#` 标有 **Manual**。追加时可勾选 **Enable … for this session only**，也可在侧栏手动开启。重连后要重新勾选，收藏不会开启这两项。带范围的 `factory/#` 和 `/device/+/status` 仍会自动恢复。

## 验证

```bash
npm run lint
npm test
go test ./...
npm run test:desktop
```

桌面冒烟测试需要可用的图形环境。独立网页使用 `ws://` 和 `wss://`，桌面版还支持 `mqtt://` 和 `mqtts://`。

## 发布

先用 `gh auth login` 登录，确认 `package.json` 版本并将要发布的提交推送到 GitHub。两条发布命令都以 `v<版本>` 为标签，向 `Swkings/MQTT-Nexus` 上传本次产物及 `SHA256SUMS`。同名文件会被替换。已有标签指向其他提交时会停止。命令不会自动提交或推送分支。

```bash
task release -- --dry-run      # 实际打包，在上传前停止
task release                   # 本机打包并上传
task release:all -- --dry-run  # 只显示将要触发的工作流
task release:all               # 触发 GitHub Actions 三平台发布
```

- **本机**使用当前工作区，在 `release/v<版本>/` 保存发行包。Linux 默认生成 DEB、RPM、GZ、AppImage 及 Windows 安装版和便携版，Windows 和 macOS 只构建各自平台的包。
- **AppImage** 默认联网下载构建工具。可将 `LINUXDEPLOY_APPIMAGE` 设为本地 linuxdeploy AppImage 路径以复用工具，或执行 `task release -- --no-appimage` 跳过该格式。
- **云端**使用当前分支或标签对应的远端提交。首次使用前需将新版工作流推送到 GitHub。命令提交构建请求后返回，在 Actions 查看进度。Linux amd64、Windows amd64、macOS arm64 全部构建和检查通过后统一上传。macOS 使用临时签名，未公证。

### 单独上传已有文件

发布脚本从 `release/` 根目录选取当前版本的桌面发行包。使用 GitHub CLI 登录后再执行上传。目标 Release 不存在时会自动创建，同名文件会被覆盖。发布前可通过 `--version`、`--tag`、`--files` 和 `--dry-run` 检查选中的文件。

```bash
npm run release:upload -- --version 2.0.2 --tag v2.0.2 --dry-run
```
