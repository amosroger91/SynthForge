# Run elevated when you press "Install" in SynthForge (and by the SynthForge installer): installs
# VB-Audio's VB-CABLE from the unchanged pack in -Dir, then names it "SynthForge" (name-device.ps1).
# Exit 0 = the cable is there and named; anything else = it isn't.
param([Parameter(Mandatory)][string]$Dir)

$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$have = { [bool](Get-PnpDevice -FriendlyName '*VB-Audio Virtual Cable*' -ErrorAction SilentlyContinue) }
if (-not (& $have)) {
  $setup = Join-Path $Dir "VBCABLE_Setup_x64.exe"
  if (-not (Test-Path $setup)) { Write-Output "missing $setup"; exit 2 }
  Start-Process -FilePath $setup -ArgumentList "-i", "-h" -WorkingDirectory $Dir -Wait
  if (-not (& $have)) { Write-Output "VB-CABLE setup did not add the device"; exit 3 }
}
& (Join-Path $here "name-device.ps1") | Write-Output
exit 0
