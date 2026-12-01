// What the page asks the app for: the assistant's model calls, installing the recording device (VB-CABLE, Windows asks for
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
  t3kSearch: (o) => ipcRenderer.invoke("t3k-search", o),
  t3kModels: (id) => ipcRenderer.invoke("t3k-models", id),
  t3kSignIn: () => ipcRenderer.invoke("t3k-signin"),
  t3kSignedIn: () => ipcRenderer.invoke("t3k-signedin"),
  // a phone on the same Wi-Fi as a controller: its notes arrive as MIDI, its joins and leaves as events
  phone: {
    state: () => ipcRenderer.invoke("phone-state"),
    set: (on) => ipcRenderer.invoke("phone-set", on),
    renew: () => ipcRenderer.invoke("phone-renew"),
    onMidi: (f) => { const h = (_e, m) => f(m); ipcRenderer.on("phone-midi", h); return () => ipcRenderer.off("phone-midi", h); },
    onEvent: (f) => { const h = (_e, m) => f(m); ipcRenderer.on("phone-event", h); return () => ipcRenderer.off("phone-event", h); },
  },
  // the assistant: its settings, the model call (keys stay in the main process), Ollama, the GPU
  agent: {
    config: () => ipcRenderer.invoke("agent-config"),
    set: (patch) => ipcRenderer.invoke("agent-set", patch),
    models: (provider) => ipcRenderer.invoke("agent-models", provider),
    gpu: () => ipcRenderer.invoke("agent-gpu"),
    ollama: () => ipcRenderer.invoke("agent-ollama"),
    ollamaStart: () => ipcRenderer.invoke("agent-ollama-start"),
    pull: (model) => ipcRenderer.invoke("agent-pull", model),
    pullCancel: (model) => ipcRenderer.invoke("agent-pull-cancel", model),
    onPull: (f) => { const h = (_e, m) => f(m); ipcRenderer.on("agent-pull", h); return () => ipcRenderer.off("agent-pull", h); },
    chat: (id, req) => ipcRenderer.invoke("agent-chat", id, req),
    stop: (id) => ipcRenderer.invoke("agent-stop", id),
    mcp: () => ipcRenderer.invoke("agent-mcp"),
  },
});
