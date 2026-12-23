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
| 预览发布文件 | `npm run release:upload -- --dry-run` | |
| 上传发布文件 | `npm run release:upload` | `task upload` |

更新前请退出应用。`task install:app` 和 `task update:app` 都是 `task install` 的别名。

更新到已发布的稳定版时，点击侧栏底部的 **Check for updates**，选择 **Download and install**。安装完成后退出并重新打开应用。

`task build:app:linux` 和 `task build:app:mac` 在对应系统上运行。`task build:app:win` 需要 NSIS 的 `makensis` 在 PATH 中。更多细节见 [Windows 安装指南](WINDOWS_INSTALL.md)。

## 订阅

- 点击左栏 **Subscriptions** 的标题可折叠或展开。拖动上沿或聚焦后按 ↑、↓ 调整高度，最多占左栏的一半。双击分隔条恢复默认高度。
- 选择 **Templates**，应用模板并保存连接后，模板会替换原来的订阅列表。更改当前连接的过滤器会清空实时视图，历史文件保留。
- `#` 和 `/#` 标有 **Manual**，每次连接或重连都要手动勾选。收藏不会开启这两项。带范围的 `factory/#`、`/device/+/status` 仍会自动恢复。

## 验证

```bash
npm run lint
npm test
go test ./...
npm run test:desktop
```

桌面冒烟测试需要可用的图形环境。独立网页使用 `ws://` 和 `wss://`，桌面版还支持 `mqtt://` 和 `mqtts://`。

## 发布

发布脚本从 `release/` 根目录选取当前版本的桌面发行包。使用 GitHub CLI 登录后再执行上传。目标 Release 不存在时会自动创建，同名文件会被覆盖。发布前可通过 `--version`、`--tag`、`--files` 和 `--dry-run` 检查选中的文件。

```bash
npm run release:upload -- --version 2.0.0 --tag v2.0.0 --dry-run
```
