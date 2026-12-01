; fwsynth installer: VB-CABLE, so other apps (Audacity, a DAW, OBS) can record fwsynth.
; VB-CABLE is VB-Audio's donationware (www.vb-cable.com), shipped unchanged as their licensing
; page allows: "VB-CABLE may also be embedded in your installer and deployed through a silent
; installation process, provided that our donationware model remains applicable". fwsynth names
; VB-Audio and links its donate page in the installer's license page and in the app.
; Installed only when no VB-CABLE is there yet; left in place on uninstall (other apps may use it).

!macro customInstall
  nsExec::ExecToStack 'powershell -NoProfile -NonInteractive -Command "if (Get-PnpDevice -FriendlyName ''*VB-Audio Virtual Cable*'' -ErrorAction SilentlyContinue) { exit 0 } else { exit 1 }"'
  Pop $0
  Pop $1
  ${If} $0 == "0"
    DetailPrint "VB-CABLE is already installed"
  ${Else}
    DetailPrint "Installing VB-CABLE by VB-Audio (donationware, www.vb-cable.com)"
    ExecWait '"$INSTDIR\resources\vbcable\VBCABLE_Setup_x64.exe" -i -h' $2
    DetailPrint "VB-CABLE setup finished ($2)"
    ; VB-Audio asks for a restart after installing the driver
    SetRebootFlag true
  ${EndIf}
!macroend
