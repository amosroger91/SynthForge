// The one native thing the page can ask for: install the recording device (VB-CABLE), which
// pops Windows' admin prompt. Everything else runs in the page.
const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("fwsynthNative", {
  installCable: () => ipcRenderer.invoke("install-cable"),
});
