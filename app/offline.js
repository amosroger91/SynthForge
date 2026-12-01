// Offline: the service worker (sw.js) keeps every firmware package, and TONE3000 artwork, as it
// downloads. "Make available offline" fetches the whole community catalog now, so every firmware
// starts with no internet. Amp models and IRs already live in the app's own library (IndexedDB),
// and presets, setlists and boards in its settings: none of those need a connection.
const $ = (s) => document.querySelector(s);

export function initOffline({ say }) {
  const btn = $("#offlinebtn"), stat = $("#offlinestat");
  if (!("serviceWorker" in navigator)) { btn.hidden = true; return; }
  navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch((e) => { stat.textContent = "offline cache unavailable: " + e.message; });

  const paint = (n) => { stat.textContent = n ? `${n} files kept offline` : ""; };
  navigator.serviceWorker.addEventListener("message", (e) => { if (e.data?.type === "count") paint(e.data.n); });
  const ask = async () => (await navigator.serviceWorker.ready).active?.postMessage({ type: "count" });
  ask();
  addEventListener("online", () => document.body.classList.remove("offline"));
  addEventListener("offline", () => { document.body.classList.add("offline"); say("No internet: SynthForge runs from what it has kept (firmwares you've played or made available offline, your tones and presets)."); });

  btn.addEventListener("click", async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) { // (the very first run: the cache starts with the next page load)
      await new Promise((ok) => { navigator.serviceWorker.addEventListener("controllerchange", ok, { once: true }); setTimeout(ok, 1500); });
    }
    btn.disabled = true;
    let list;
    try { list = (await (await fetch("fm1/firmwares.json")).json()).firmwares; }
    catch { say("The firmware catalog isn't here: build the emulator first (npm run build:fm1)."); btn.disabled = false; return; }
    const urls = [...new Set(list.filter((f) => !f.byo).map((f) => (f.embedded ? f.installer : f.package)).filter((u) => /^https:/.test(u || "")))];
    let done = 0, failed = 0, i = 0;
    const one = async () => {
      while (i < urls.length) {
        const u = urls[i++];
        try { const r = await fetch(u); if (!r.ok) failed++; else await r.arrayBuffer(); } catch { failed++; }
        done++;
        btn.textContent = `Downloading ${done}/${urls.length}…`;
      }
    };
    await Promise.all([one(), one(), one(), one()]);
    btn.disabled = false; btn.textContent = "Make available offline";
    say(failed ? `Kept ${done - failed} of ${urls.length} firmwares for offline use (${failed} couldn't be downloaded now: they'll be kept when they first run).`
      : `All ${urls.length} community firmwares are kept: SynthForge runs them with no internet.`);
    ask();
  });
}
