Unicode true
Name "MQTT Nexus"
OutFile "${OUTPUT}"
Icon "..\icon.ico"
UninstallIcon "..\icon.ico"
VIProductVersion "${VERSION}.0"
VIFileVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "MQTT Nexus"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "FileDescription" "MQTT Nexus Installer"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "MQTT Nexus Team"
RequestExecutionLevel user
InstallDir "$LOCALAPPDATA\Programs\MQTT Nexus"
InstallDirRegKey HKCU "Software\MQTT Nexus" "InstallDir"
!define UninstallKey "Software\Microsoft\Windows\CurrentVersion\Uninstall\MQTT Nexus"

Page directory
Page instfiles
UninstPage uninstConfirm
UninstPage instfiles

Section "Install"
  SetOutPath "$INSTDIR"
  File /oname=mqtt-nexus.exe "${BINARY}"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortcut "$SMPROGRAMS\MQTT Nexus.lnk" "$INSTDIR\mqtt-nexus.exe"
  CreateShortcut "$DESKTOP\MQTT Nexus.lnk" "$INSTDIR\mqtt-nexus.exe"
  WriteRegStr HKCU "Software\MQTT Nexus" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "${UninstallKey}" "DisplayName" "MQTT Nexus"
  WriteRegStr HKCU "${UninstallKey}" "DisplayIcon" "$INSTDIR\mqtt-nexus.exe"
  WriteRegStr HKCU "${UninstallKey}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UninstallKey}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
SectionEnd

Section "Uninstall"
  Delete "$SMPROGRAMS\MQTT Nexus.lnk"
  Delete "$DESKTOP\MQTT Nexus.lnk"
  Delete "$INSTDIR\mqtt-nexus.exe"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
  DeleteRegKey HKCU "${UninstallKey}"
  DeleteRegValue HKCU "Software\MQTT Nexus" "InstallDir"
  DeleteRegKey /ifempty HKCU "Software\MQTT Nexus"
SectionEnd
