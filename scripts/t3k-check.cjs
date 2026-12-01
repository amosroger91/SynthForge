// TONE3000 sign-in plumbing, without a real account: starts Browse with a test key, reads the
// sign-in's state from the TONE3000 window, then delivers the callback the way another browser
// would (to the app's own server). TONE3000 rejects the fake code; the app must catch the
// callback, close the window and say so. Also checks Copy and an expired callback.
//   npx electron scripts/t3k-check.cjs
process.env.FWSYNTH_TEST = "1";
const { app, BrowserWindow, clipboard } = require("electron");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [];
app.on("web-contents-created", (_e, wc) => wc.on("console-message", (_ev, level, msg, line, src) => { if (level >= 3 && /127\.0\.0\.1/.test(src)) errors.push(`${src}:${line} ${msg}`); }));
require("../main.cjs");
let started = false;
app.on("browser-window-created", (_e, win) => win.webContents.once("did-finish-load", async () => {
  if (started) return; started = true;
  const wc = win.webContents, js = (s) => wc.executeJavaScript(s);
  const base = new URL(wc.getURL()).origin;
  try {
    await sleep(2500);
    await js(`window.fwsynthNative.t3kSetKey("pk_test_fwsynth_123456")`);
    // Copy
    clipboard.writeText("");
    await js(`document.querySelector("#t3kkeybtn").click()`); await sleep(300);
    await js(`document.querySelector("#t3kkey .copy").click()`); await sleep(300);
    console.log("copied:", JSON.stringify(clipboard.readText()), "· button:", await js(`document.querySelector("#t3kkey .copy").textContent`));
    await js(`document.querySelector("#t3kkey").close()`);
    // an old callback (no sign-in waiting for it)
    const old = await (await fetch(base + "/tone3000/callback?code=x&state=nope&tone_id=1")).text();
    console.log("expired callback page:", /expired/.test(old));
    // Browse -> TONE3000 window -> callback through the server
    await js(`document.querySelector("#slot-nam .t3k").click()`);
    await sleep(2500);
    const t3k = BrowserWindow.getAllWindows().find((w) => w !== win && /tone3000/.test(w.webContents.getURL() + w.webContents.getURL()));
    const authUrl = t3k ? t3k.webContents.getURL() : "";
    console.log("TONE3000 window open:", !!t3k, "· at", authUrl.replace(/\?.*/, ""));
    const firstUrl = t3k?.webContents.navigationHistory?.getEntryAtIndex?.(0)?.url || authUrl;
    const state = new URL(firstUrl).searchParams.get("state");
    console.log("state found:", !!state);
    const page = await (await fetch(`${base}/tone3000/callback?code=fake-code&state=${state}&tone_id=27468`)).text();
    console.log("callback page:", page.replace(/<[^>]+>/g, "").trim().slice(0, 120));
    await sleep(800);
    console.log("TONE3000 window closed:", !t3k || t3k.isDestroyed(), "· hint:", await js(`document.querySelector("#hint").textContent`));
    await js(`window.fwsynthNative.t3kSetKey("")`);
  } catch (e) { console.log("FAILED:", e.message); }
  console.log(errors.length ? "page errors:\n" + errors.join("\n") : "no page errors");
  app.exit(0);
}));
