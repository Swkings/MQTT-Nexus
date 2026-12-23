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
| 安装工作区版本 | `node scripts/install-app.js` | `task install:app` 或 `task update:app` |
| 预览发布文件 | `npm run release:upload -- --dry-run` | |
| 上传发布文件 | `npm run release:upload` | `task upload` |

`task build:app:linux` 和 `task build:app:mac` 在对应系统上运行。`task build:app:win` 需要 NSIS 的 `makensis` 在 PATH 中。更多细节见 [Windows 安装指南](WINDOWS_INSTALL.md)。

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
npm run release:upload -- --version 1.3.0 --tag v1.3.0 --dry-run
```
