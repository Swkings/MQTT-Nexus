# MQTT Nexus Windows 安装指南

运行 Wails 3 桌面版需要 Microsoft Edge WebView2 Runtime。下载发行包时，按处理器架构选择 `amd64` 或 `arm64`。

| 文件 | 用途 |
| --- | --- |
| `MQTT-Nexus-Setup-<版本>-<架构>.exe` | 安装到当前用户目录，并创建桌面和开始菜单快捷方式 |
| `MQTT-Nexus-Portable-<版本>-<架构>.exe` | 直接运行，配置和历史仍保存到用户的应用数据目录 |

## 从源码安装

安装 Go 1.26、Node.js 22.12 或更高版本、npm 和 Git。打开 PowerShell，在仓库根目录执行以下命令。

```powershell
go install github.com/wailsapp/wails/v3/cmd/wails3@v3.0.0
$env:Path += ";$(go env GOPATH)\bin"
wails3 version
.\scripts\install.bat
```

本地安装默认目录为 `%LOCALAPPDATA%\Programs\mqtt-nexus-local`，启动项是 **MQTT Nexus (Local)**。更新前请关闭应用，再执行 `wails3 task install`。如果只需安装前端依赖，可使用 `.\scripts\install.bat --skip-build`。

## 开发与打包

```powershell
wails3 dev
wails3 build
wails3 package
```

`wails3 build` 生成 `bin\mqtt-nexus.exe`，可用 `wails3 task run` 启动。`wails3 package` 生成便携版和安装程序并写入 `release\`，需提前安装 NSIS 并将 `makensis.exe` 所在目录加入 PATH。版本来自根目录 [version.yaml](../version.yaml)，可用 `wails3 task version` 确认。Linux 上安装 NSIS 后也可以通过 `wails3 package GOOS=windows GOARCH=amd64` 交叉构建。
