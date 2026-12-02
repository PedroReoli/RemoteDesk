!macro NSIS_HOOK_POSTINSTALL
  ; Refresh the owned Start menu shortcut on updates as well as fresh installs.
  CreateShortCut "$SMPROGRAMS\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe" "" "$INSTDIR\RemoteDesk.ico" 0
  !insertmacro SetLnkAppUserModelId "$SMPROGRAMS\${PRODUCTNAME}.lnk"
!macroend
