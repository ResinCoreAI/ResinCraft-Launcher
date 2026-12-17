; ResinCraft Launcher's NSIS hooks (tauri.conf.json → bundle.windows.nsis.installerHooks).

; ---------------------------------------------------------------------------------------------------------------------
; Replacing resincraft.exe while an old copy still has it open.
;
; An update starts this installer and the old launcher exits, but the old process can hold the file a little longer,
; and sometimes it never lets go: a process that started exiting can get stuck (no threads left, the file still mapped,
; and TerminateProcess says "Access is denied"), and a copy started as administrator can't be stopped from here. NSIS
; then failed with "Error opening file for writing". So before the files are copied (NSIS_HOOK_PREINSTALL):
;   1. wait up to 2 s for the file to be free, as it normally is once the old launcher has exited;
;   2. then stop every running resincraft.exe that has this file open (Restart Manager lists them), every 2 s;
;   3. after about 8 s, rename the file to resincraft.exe.old<N>: Windows lets a running program's file be renamed,
;      so the new version goes in its place even when the old process can't be stopped. The .old files are deleted by
;      the next install or update, by the launcher at start (updater.rs), and by the uninstaller;
;   4. only if even that fails, say which process to close (Retry / Cancel).
; ---------------------------------------------------------------------------------------------------------------------

; The program's name without .exe (tauri.conf.json mainBinaryName). Tauri's installer.nsi includes this file before it
; defines MAINBINARYNAME, so the functions below can't use that one.
!define RC_BINARY "resincraft"

Var RcStuck       ; process IDs of copies that couldn't be stopped
Var RcStuckAlive  ; those of them that still run (as administrator), not just stuck exiting
Var RcMoved       ; 1 once the old file was moved aside

; Stops every running resincraft.exe that has $INSTDIR\resincraft.exe open, and lists in $RcStuck (and
; $RcStuckAlive) the ones it couldn't stop.
Function RcStopRunning
  Push $0
  Push $1
  Push $2
  Push $3
  Push $4
  Push $5
  Push $6
  Push $7
  Push $8
  Push $9
  Push $R0
  StrCpy $RcStuck ""
  StrCpy $RcStuckAlive ""
  !insertmacro RestartManager_StartSession $R0
  ${If} $R0 != ""
    !insertmacro RestartManager_RegisterFile $R0 "$INSTDIR\${RC_BINARY}.exe"
    ${If} $0 = 0
      ; Room for 10 RM_PROCESS_INFO of 668 bytes each; the process ID is the first field.
      System::Alloc 6680
      Pop $3
      StrCpy $2 10
      System::Call 'RSTRTMGR::RmGetList(i R0, *i .r1, *i r2r2, p r3, *i .r4) i .r0'
      ${If} $0 = 0
        StrCpy $4 0
        ${DoWhile} $4 < $2
          IntOp $5 $4 * 668
          IntOp $5 $5 + $3
          System::Call '*$5(i .r6)'
          ; Only copies of the launcher are stopped. A process that has the file open but whose program can't be
          ; read is one that is already exiting: it can't be stopped either.
          StrCpy $8 ""
          System::Call 'kernel32::OpenProcess(i 0x1000, i 0, i r6) p .r7'
          ${If} $7 P<> 0
            System::Call 'kernel32::QueryFullProcessImageNameW(p r7, i 0, w .r8, *i ${NSIS_MAX_STRLEN}) i .r9'
            ${If} $9 = 0
              StrCpy $8 ""
            ${EndIf}
            System::Call 'kernel32::CloseHandle(p r7)'
          ${EndIf}
          ${If} $8 == ""
            StrCpy $RcStuck "$RcStuck $6"
          ${Else}
            ${GetFileName} "$8" $8
            ${If} $8 == "${RC_BINARY}.exe"
              StrCpy $9 0
              System::Call 'kernel32::OpenProcess(i 1, i 0, i r6) p .r7'
              ${If} $7 P<> 0
                System::Call 'kernel32::TerminateProcess(p r7, i 1) i .r9'
                System::Call 'kernel32::CloseHandle(p r7)'
              ${EndIf}
              ${If} $9 = 0
                StrCpy $RcStuck "$RcStuck $6"
                StrCpy $RcStuckAlive "$RcStuckAlive $6"
              ${EndIf}
            ${EndIf}
          ${EndIf}
          IntOp $4 $4 + 1
        ${Loop}
      ${EndIf}
      System::Free $3
    ${EndIf}
    !insertmacro RestartManager_EndSession $R0
  ${EndIf}
  Pop $R0
  Pop $9
  Pop $8
  Pop $7
  Pop $6
  Pop $5
  Pop $4
  Pop $3
  Pop $2
  Pop $1
  Pop $0
FunctionEnd

; Makes sure $INSTDIR\resincraft.exe can be written (steps 1-4 above).
Function RcFreeMainBinary
  Push $0
  Push $1
  Push $2
  StrCpy $RcMoved 0
  StrCpy $RcStuck ""
  StrCpy $RcStuckAlive ""
  ; Left from an earlier update that had to move a stuck copy aside (still-open ones stay until the next time).
  Delete "$INSTDIR\${RC_BINARY}.exe.old*"
  StrCpy $1 0
  rc_check:
    ${IfNot} ${FileExists} "$INSTDIR\${RC_BINARY}.exe"
      Goto rc_done
    ${EndIf}
    ClearErrors
    FileOpen $0 "$INSTDIR\${RC_BINARY}.exe" a
    ${IfNot} ${Errors}
      FileClose $0
      Goto rc_done
    ${EndIf}
    ${If} $1 >= 16
      Goto rc_move
    ${EndIf}
    ${If} $1 >= 4
      IntOp $2 $1 % 4
      ${If} $2 = 0
        DetailPrint "Closing ResinCraft Launcher..."
        Call RcStopRunning
      ${EndIf}
    ${EndIf}
    IntOp $1 $1 + 1
    Sleep 500
    Goto rc_check

  rc_move:
    StrCpy $2 1
    ${While} ${FileExists} "$INSTDIR\${RC_BINARY}.exe.old$2"
      IntOp $2 $2 + 1
    ${EndWhile}
    ClearErrors
    Rename "$INSTDIR\${RC_BINARY}.exe" "$INSTDIR\${RC_BINARY}.exe.old$2"
    ${IfNot} ${Errors}
      DetailPrint "The old ResinCraft Launcher couldn't be closed; its file was moved aside."
      StrCpy $RcMoved 1
      Goto rc_done
    ${EndIf}
    Call RcStopRunning
    ${If} $RcStuck == ""
      StrCpy $0 "another program"
    ${Else}
      StrCpy $0 "resincraft.exe, process ID$RcStuck"
    ${EndIf}
    MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "ResinCraft Launcher can't be updated: $INSTDIR\${RC_BINARY}.exe is still in use by $0.$\r$\n$\r$\nClose it in Task Manager (Details tab; if it was started as administrator, open Task Manager as administrator too), then click Retry. If it won't close, restart Windows and run the update again." /SD IDCANCEL IDRETRY rc_retry
    Abort "ResinCraft Launcher is still running ($0). Close it and run the update again."
  rc_retry:
    StrCpy $1 4
    Goto rc_check

  rc_done:
  Pop $2
  Pop $1
  Pop $0
FunctionEnd

!macro NSIS_HOOK_PREINSTALL
  Call RcFreeMainBinary
!macroend

!macro NSIS_HOOK_POSTINSTALL
  ; The new version is in place, but an old copy running as administrator is still open: the new one would only
  ; bring that one to the front, so the player needs to close it.
  ${If} $RcMoved = 1
  ${AndIf} $RcStuckAlive != ""
    MessageBox MB_OK|MB_ICONINFORMATION "ResinCraft Launcher is updated, but an older copy that was started as administrator is still running (process ID$RcStuckAlive) and couldn't be closed.$\r$\n$\r$\nClose it in Task Manager, then open ResinCraft Launcher again." /SD IDOK
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  ; Files moved aside by an update (see above), and the folder if that leaves it empty.
  Delete "$INSTDIR\${RC_BINARY}.exe.old*"
  RMDir "$INSTDIR"
!macroend

; Before uninstalling: offer to save the player's chat history (src-tauri/src/chat.rs) to Documents as one compressed
; file they can open in ResinCraft again. Not for updates (the new version installs over this one) or silent uninstalls.
!macro NSIS_HOOK_PREUNINSTALL
  IfSilent rc_chats_done
  ClearErrors
  ${GetOptions} $CMDLINE "/UPDATE" $R0
  IfErrors 0 rc_chats_done
  IfFileExists "$APPDATA\ResinCraft Launcher\chats.db" 0 rc_chats_done
  MessageBox MB_YESNO|MB_ICONQUESTION "Save your ResinCraft chat history before uninstalling?$\r$\n$\r$\nIt goes into your Documents folder as one file. Open it in ResinCraft (Inbox, Chat, Open saved chats) to get your chats back." IDNO rc_chats_done
  ExecWait '"$INSTDIR\${MAINBINARYNAME}.exe" --export-chats "$DOCUMENTS"' $R1
  StrCmp $R1 "0" 0 rc_chats_failed
  MessageBox MB_OK|MB_ICONINFORMATION "Your chat history was saved in your Documents folder (ResinCraft-chats-…)."
  Goto rc_chats_done
  rc_chats_failed:
  StrCmp $R1 "3" rc_chats_done
  MessageBox MB_OK|MB_ICONEXCLAMATION "Your chat history couldn't be saved. Uninstalling goes on; your chats are still in $APPDATA\ResinCraft Launcher unless you delete that folder."
  rc_chats_done:
!macroend
