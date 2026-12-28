# MQTT Nexus 在线安装

在线脚本从 GitHub 的 `develop` 分支浅克隆最新源码到当前目录下的 `mqtt-nexus`，默认构建桌面版并安装到当前用户的应用目录。请先安装 Git，准备好[构建环境](INSTALL.md)，并关闭正在运行的 MQTT Nexus。

## Linux 和 macOS

```bash
curl -fsSL https://raw.githubusercontent.com/Swkings/MQTT-Nexus/develop/scripts/install-online.sh -o install-online.sh
bash install-online.sh
```

使用 `bash install-online.sh --web` 可以仅构建网页。使用 `--skip-build` 可以仅下载源码并安装前端依赖。

## Windows PowerShell

```powershell
Invoke-WebRequest -UseBasicParsing https://raw.githubusercontent.com/Swkings/MQTT-Nexus/develop/scripts/install-online.ps1 -OutFile install-online.ps1
.\install-online.ps1
```

PowerShell 脚本提供 `-Web` 和 `-SkipBuild` 选项。

## Windows CMD

```bat
curl.exe -fsSL https://raw.githubusercontent.com/Swkings/MQTT-Nexus/develop/scripts/install-online.bat -o install-online.bat
install-online.bat
```

CMD 脚本提供 `--web` 和 `--skip-build` 选项，与 Bash 版本一致。

## 已有工作区

克隆遇到非空目录时会停止。若已有工作区，请进入仓库根目录，更新到需要的版本并关闭应用，再执行 `wails3 task install`。该命令会按需安装 `frontend/` 的依赖，只更新当前用户的应用副本，保留原有配置和消息文件。
