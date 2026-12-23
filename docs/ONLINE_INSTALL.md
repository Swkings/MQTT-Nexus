# MQTT Nexus 在线安装

在线脚本从 GitHub 的 `main` 分支克隆源码到当前目录下的 `mqtt-nexus`，再运行该分支自带的安装脚本。请先安装 Git 并准备好[构建环境](INSTALL.md)。如需安装当前开发分支，直接在对应工作区运行本地安装脚本。

## Linux 和 macOS

```bash
curl -fsSL https://raw.githubusercontent.com/Swkings/MQTT-Nexus/main/scripts/install-online.sh -o install-online.sh
bash install-online.sh
```

使用 `bash install-online.sh --web` 可以仅构建网页。使用 `--skip-build` 可以仅下载源码并安装前端依赖。

## Windows PowerShell

```powershell
Invoke-WebRequest -UseBasicParsing https://raw.githubusercontent.com/Swkings/MQTT-Nexus/main/scripts/install-online.ps1 -OutFile install-online.ps1
.\install-online.ps1
```

PowerShell 脚本提供 `-Web` 和 `-SkipBuild` 选项。也可以使用 CMD 运行 `install-online.bat`，参数与 Bash 版本一致。

## 已有工作区

克隆遇到非空目录时会停止。若已有工作区，请进入仓库根目录，更新到需要的版本并关闭应用，再执行 `wails3 task install`。该命令会按需安装 `frontend/` 的依赖，只更新当前用户的应用副本，保留原有配置和消息文件。
