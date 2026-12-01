; SynthForge installer: VB-CABLE, so other apps (Audacity, a DAW, OBS) can record SynthForge.
; VB-CABLE is VB-Audio's donationware (www.vb-cable.com), shipped unchanged as their licensing
; page allows: "VB-CABLE may also be embedded in your installer and deployed through a silent
; installation process, provided that our donationware model remains applicable". SynthForge names
; VB-Audio and links its donate page in the installer's license page and in the app.
; Installed only when no VB-CABLE is there yet, then its Windows endpoints are named "SynthForge"
; (recording) and "SynthForge playback". A VB-CABLE that was already there keeps its names, since
; other apps may use it. Left in place on uninstall for the same reason.

!macro customInstall
  nsExec::ExecToStack 'powershell -NoProfile -NonInteractive -Command "if (Get-PnpDevice -FriendlyName ''*VB-Audio Virtual Cable*'' -ErrorAction SilentlyContinue) { exit 0 } else { exit 1 }"'
  Pop $0
  Pop $1
  ${If} $0 == "0"
    DetailPrint "VB-CABLE is already installed: other apps record SynthForge from CABLE Output"
  ${Else}
    DetailPrint "Installing VB-CABLE by VB-Audio (donationware, www.vb-cable.com)"
    ExecWait '"$INSTDIR\resources\vbcable\VBCABLE_Setup_x64.exe" -i -h' $2
    DetailPrint "VB-CABLE setup finished ($2)"
    DetailPrint "Naming the recording device SynthForge"
    nsExec::ExecToLog 'powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$INSTDIR\resources\name-device.ps1"'
    Pop $3
  ${EndIf}
!macroend
