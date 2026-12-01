# Run elevated by the SynthForge installer right after it installs VB-CABLE: names the cable's
# recording side "SynthForge" so other apps (Audacity, a DAW, OBS) list it as
# "SynthForge (VB-Audio Virtual Cable)". The playback side becomes "SynthForge playback".
# Only the Windows endpoint names change; VB-Audio's driver and files stay as shipped.
# Exit code: number of endpoints named (0 = cable not there yet).
param([string]$Name = "SynthForge")

Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;

public static class FwsynthName {
  [StructLayout(LayoutKind.Sequential)] public struct PROPERTYKEY { public Guid fmtid; public int pid; }
  [StructLayout(LayoutKind.Explicit)] public struct PROPVARIANT {
    [FieldOffset(0)] public ushort vt;
    [FieldOffset(8)] public IntPtr p;
    [FieldOffset(16)] public IntPtr pad;
  }
  [ComImport, Guid("886d8eeb-8cf2-4446-8d02-cdba1dbdcf99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IPropertyStore {
    int GetCount(out int c);
    int GetAt(int i, out PROPERTYKEY k);
    int GetValue(ref PROPERTYKEY k, out PROPVARIANT v);
    int SetValue(ref PROPERTYKEY k, ref PROPVARIANT v);
    int Commit();
  }
  [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDevice {
    int Activate(ref Guid iid, int ctx, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o);
    int OpenPropertyStore(int access, out IPropertyStore store);
    int GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
    int GetState(out int state);
  }
  [ComImport, Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDeviceCollection { int GetCount(out int c); int Item(int i, out IMMDevice d); }
  [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDeviceEnumerator { int EnumAudioEndpoints(int flow, int mask, out IMMDeviceCollection c); }
  [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumerator { }

  static readonly Guid DEV = new Guid("a45c254e-df1c-4efd-8020-67d146a850e0");
  static readonly Guid IFACE = new Guid("026e516e-b814-414b-83cd-856d6fef4822");

  static string Get(IPropertyStore s, Guid g, int pid) {
    var k = new PROPERTYKEY { fmtid = g, pid = pid };
    PROPVARIANT v;
    if (s.GetValue(ref k, out v) != 0 || v.vt != 31) return "";
    return Marshal.PtrToStringUni(v.p);
  }

  // flow 0 = playback, 1 = recording. Returns how many endpoints were renamed.
  public static int Rename(int flow, string name) {
    var e = (IMMDeviceEnumerator)new MMDeviceEnumerator();
    IMMDeviceCollection c; e.EnumAudioEndpoints(flow, 0xF, out c);
    int n; c.GetCount(out n); int done = 0;
    for (int i = 0; i < n; i++) {
      IMMDevice d; c.Item(i, out d);
      IPropertyStore r; if (d.OpenPropertyStore(0, out r) != 0) continue;
      if (Get(r, IFACE, 2) != "VB-Audio Virtual Cable") continue;
      IPropertyStore w; if (d.OpenPropertyStore(1, out w) != 0) continue; // STGM_WRITE (needs admin)
      var k = new PROPERTYKEY { fmtid = DEV, pid = 2 }; // PKEY_Device_DeviceDesc
      var v = new PROPVARIANT { vt = 31, p = Marshal.StringToCoTaskMemUni(name) };
      if (w.SetValue(ref k, ref v) == 0 && w.Commit() == 0) done++;
      Marshal.FreeCoTaskMem(v.p);
    }
    return done;
  }
}
"@

# The cable's endpoints can take a few seconds to appear after its setup returns.
$n = 0
for ($t = 0; $t -lt 20 -and $n -eq 0; $t++) {
  if ($t) { Start-Sleep -Seconds 1 }
  try { $n += [FwsynthName]::Rename(1, $Name) } catch { Write-Output "recording: $_" }
  try { $n += [FwsynthName]::Rename(0, "$Name playback") } catch { Write-Output "playback: $_" }
}
Write-Output "named $n endpoint(s)"
exit $n
