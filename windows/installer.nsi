; SPDX-License-Identifier: AGPL-3.0-or-later
Unicode true
!include "MUI2.nsh"
Name "Amazing History"
OutFile "${OUT}"
; The folder and the uninstall key keep the first name of the app, so that this replaces an older version.
InstallDir "$LOCALAPPDATA\Programs\History With Sona"
RequestExecutionLevel user
SetCompressor lzma
!define UKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\HistoryWithSona"
!define MUI_ICON "${SRC}/resources/app/icon.ico"
!insertmacro MUI_PAGE_LICENSE "${SRC}/LICENSE-AMAZING-HISTORY.txt"
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\AmazingHistory.exe"
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"
Section
  SetOutPath "$INSTDIR"
  Delete "$SMPROGRAMS\History With Sona.lnk"
  Delete "$DESKTOP\History With Sona.lnk"
  Delete "$INSTDIR\HistoryWithSona.exe"
  Delete "$INSTDIR\LICENSE-HISTORY-WITH-SONA.txt"
  File /r "${SRC}/*"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortcut "$SMPROGRAMS\Amazing History.lnk" "$INSTDIR\AmazingHistory.exe" "" "$INSTDIR\resources\app\icon.ico"
  CreateShortcut "$DESKTOP\Amazing History.lnk" "$INSTDIR\AmazingHistory.exe" "" "$INSTDIR\resources\app\icon.ico"
  WriteRegStr HKCU "${UKEY}" "DisplayName" "Amazing History"
  WriteRegStr HKCU "${UKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UKEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
SectionEnd
Section "Uninstall"
  Delete "$SMPROGRAMS\Amazing History.lnk"
  Delete "$DESKTOP\Amazing History.lnk"
  RMDir /r "$LOCALAPPDATA\Programs\History With Sona"
  DeleteRegKey HKCU "${UKEY}"
SectionEnd
