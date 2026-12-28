param([switch]$Web, [switch]$SkipBuild)

$ErrorActionPreference = 'Stop'
if ($Web -and $SkipBuild) { throw 'Specify either -Web or -SkipBuild.' }
git clone --depth 1 --branch develop https://github.com/Swkings/MQTT-Nexus.git mqtt-nexus
if ($LASTEXITCODE -ne 0) { throw 'Git clone failed.' }

if ($Web) {
    & .\mqtt-nexus\scripts\install.bat --web
} elseif ($SkipBuild) {
    & .\mqtt-nexus\scripts\install.bat --skip-build
} else {
    & .\mqtt-nexus\scripts\install.bat
}
if ($LASTEXITCODE -ne 0) { throw 'Installation failed.' }
