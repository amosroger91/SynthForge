// What the page asks the app for: installing the recording device (VB-CABLE, Windows asks for
// admin) and TONE3000's sign-in and downloads (outside the page's origin). The rest runs in the page.
const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("fwsynthNative", {
  installCable: () => ipcRenderer.invoke("install-cable"),
  copy: (text) => ipcRenderer.invoke("copy", text),
  // TONE3000: pick a tone in their browser (format "nam" or "ir"), then download one of its models
  t3kConfigured: () => ipcRenderer.invoke("t3k-configured"),
  t3kKey: () => ipcRenderer.invoke("t3k-key"),
  t3kSetKey: (key) => ipcRenderer.invoke("t3k-setkey", key),
  t3kSelect: (format) => ipcRenderer.invoke("t3k-select", format),
  t3kDownload: (url) => ipcRenderer.invoke("t3k-download", url),
});
