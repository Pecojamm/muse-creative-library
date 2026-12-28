!macro customInstallMode
  # 强制显示安装目录选择页面
  StrCpy $INSTDIR "$LOCALAPPDATA\Programs\Muse"
!macroend

!macro customInstall
  # 保险：无论用户在组件页是否勾选"创建快捷方式"，都强制创建桌面和开始菜单快捷方式。
  # 曾因默认组件页步骤未执行导致安装后完全没有快捷方式，此处显式创建兜底。
  CreateShortcut "$DESKTOP\Muse.lnk" "$INSTDIR\Muse.exe" "" "$INSTDIR\Muse.exe" 0
  CreateShortcut "$SMPROGRAMS\Muse.lnk" "$INSTDIR\Muse.exe" "" "$INSTDIR\Muse.exe" 0
!macroend

!macro customUnInstall
  # 卸载时同步清理快捷方式
  Delete "$DESKTOP\Muse.lnk"
  Delete "$SMPROGRAMS\Muse.lnk"
!macroend
