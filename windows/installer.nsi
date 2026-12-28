; SPDX-License-Identifier: AGPL-3.0-or-later
Unicode true
!include "MUI2.nsh"
Name "History With Sona"
OutFile "${OUT}"
InstallDir "$LOCALAPPDATA\Programs\History With Sona"
RequestExecutionLevel user
SetCompressor lzma
!define UKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\HistoryWithSona"
!define MUI_ICON "${SRC}/resources/app/icon.ico"
!insertmacro MUI_PAGE_LICENSE "${SRC}/LICENSE-HISTORY-WITH-SONA.txt"
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\HistoryWithSona.exe"
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"
Section
  SetOutPath "$INSTDIR"
  File /r "${SRC}/*"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortcut "$SMPROGRAMS\History With Sona.lnk" "$INSTDIR\HistoryWithSona.exe" "" "$INSTDIR\resources\app\icon.ico"
  CreateShortcut "$DESKTOP\History With Sona.lnk" "$INSTDIR\HistoryWithSona.exe" "" "$INSTDIR\resources\app\icon.ico"
  WriteRegStr HKCU "${UKEY}" "DisplayName" "History With Sona"
  WriteRegStr HKCU "${UKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UKEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
SectionEnd
Section "Uninstall"
  Delete "$SMPROGRAMS\History With Sona.lnk"
  Delete "$DESKTOP\History With Sona.lnk"
  RMDir /r "$LOCALAPPDATA\Programs\History With Sona"
  DeleteRegKey HKCU "${UKEY}"
SectionEnd
