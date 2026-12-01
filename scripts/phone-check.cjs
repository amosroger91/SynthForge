// The computer keyboard and the phone controller, end to end, in an isolated profile:
//   npx electron scripts/phone-check.cjs
// Plays from the computer's keys (and checks typing in a text field doesn't), turns the phone
// link on, opens the phone page in a second window over the computer's network address, plays a
// key, a slide, a pad and the bend strip over the WebSocket, times a note's trip, checks a phone
// that vanishes lets go of its notes, that wrong links get nothing, and that New link and Off cut
// phones off.
process.env.FWSYNTH_TEST = "1";
const { app, BrowserWindow } = require("electron");
const http = require("node:http");
app.commandLine.appendSwitch("disable-features", "CalculateNativeWinOcclusion");
app.commandLine.appendSwitch("disable-background-timer-throttling");
require("../main.cjs");
// --shots=<dir>: also save pictures of the phone page and the dialog there
const shots = process.argv.slice(2).find((a) => a.startsWith("--shots="))?.slice(8);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let started = false, fails = 0;
const ok = (cond, what, extra = "") => { console.log((cond ? "ok   " : "FAIL ") + what + (extra ? "  " + extra : "")); if (!cond) fails++; };
const get = (url) => new Promise((r) => http.get(url, (res) => { res.resume(); r(res.statusCode); }).on("error", () => r(0)));
setTimeout(() => { console.log("timed out"); app.exit(1); }, 180000);

app.on("browser-window-created", (_e, win) => win.webContents.once("did-finish-load", async () => {
  if (started) return; started = true;
  const wc = win.webContents, js = (s) => wc.executeJavaScript(s);
  wc.setAudioMuted(true);
  wc.on("console-message", (_e, level, msg) => { if (level >= 3) console.log("  [page error]", msg); });
  const until = async (src, ms = 15000, w = js) => { const end = Date.now() + ms; while (Date.now() < end) { if (await w(src).catch(() => false)) return true; await sleep(30); } return false; };
  const isDown = (n) => js(`!!document.querySelector('#keys [data-note="${n}"]')?.classList.contains("down")`);
  const key = async (k, down) => { wc.sendInputEvent({ type: down ? "keyDown" : "keyUp", keyCode: k }); await sleep(120); };
  try {
    await js(`localStorage.clear(); location.reload()`).catch(() => {});
    await sleep(1500);
    await until(`!!window.fwsynthAgent && document.querySelector('#fw').options.length > 2`, 60000);
    win.focus(); wc.focus();
    await js(`document.activeElement?.blur(); document.body.focus()`);

    // ------------------------------------------------ computer keyboard
    ok(await js(`document.querySelector('#qwertybtn').textContent`) === "⌨ C4", "keyboard button shows the octave", await js(`document.querySelector('#qwertybtn').textContent`));
    ok(await js(`document.querySelector('#keys [data-note="60"]')?.dataset.qwerty`) === "A", "on-screen C4 is labelled A");
    await key("A", true); ok(await isDown(60), "A plays C4");
    await key("W", true); ok(await isDown(61), "W plays C#4 with A still held");
    await key("A", false); await key("W", false);
    ok(!(await isDown(60)) && !(await isDown(61)), "letting go releases them");
    await key("Z", false); await key("Z", true); await key("Z", false);
    await key("A", true); ok(await isDown(48), "Z drops an octave: A plays C3"); await key("A", false);
    await key("X", true); await key("X", false);
    await key(";", true); ok(await isDown(76), "; plays E5"); await key(";", false);
    await js(`document.querySelector('#modes [data-mode="dx7"]').click()`);
    await until(`!!document.querySelector('#engine').contentWindow?.fwsynthDx7?.snapshot()`, 20000);
    await sleep(500);
    await js(`document.querySelector('#engine').contentWindow.document.querySelector('input[type=range]')?.focus()`);
    await key("D", true); ok(await isDown(64), "plays while a DX7 slider has focus (D = E4)"); await key("D", false);
    ok(!(await isDown(64)), "and lets go");
    await js(`document.querySelector('#agentbtn').click()`); await until(`document.body.classList.contains('agent-open')`);
    await js(`document.querySelector('#aginput').focus()`);
    await key("S", true); wc.sendInputEvent({ type: "char", keyCode: "s" }); await sleep(100); ok(!(await isDown(62)), "typing in the assistant's box doesn't play"); await key("S", false);
    ok((await js(`document.querySelector('#aginput').value`)).toLowerCase() === "s", "and the letter is typed");
    await js(`document.querySelector('#aginput').value = ''; document.querySelector('#agclose').click(); document.activeElement?.blur()`);
    await js(`document.querySelector('#qwertybtn').click()`);
    await key("A", true); ok(!(await isDown(60)), "⌨ off: A plays nothing"); await key("A", false);
    await js(`document.querySelector('#qwertybtn').click()`);

    // ------------------------------------------------ phone
    let st = await js(`fwsynthNative.phone.state()`);
    ok(!st.on && !st.running, "phone link starts off");
    st = await js(`fwsynthNative.phone.set(true)`);
    ok(st.running && st.port > 0, "turned on, listening", `port ${st.port}`);
    const lan = st.urls.find((u) => !u.virtual) || st.urls[0];
    ok(!!lan, "found this computer's network address", lan ? `${lan.ip} (${lan.name})` : "");
    ok(!!lan && lan.svg.startsWith("<svg") && lan.svg.includes("<path"), "made a QR code");
    const token = /\/p\/([^/]+)\//.exec(lan.url)[1];
    const base = `http://${lan.ip}:${st.port}`;
    ok(await get(`${base}/p/${token}/`) === 200, "the page is served at the secret link");
    ok(await get(`${base}/p/wrong${token.slice(5)}/`) === 404, "a wrong link gets nothing");
    ok(await get(`${base}/`) === 404 && await get(`${base}/index.html`) === 404, "the app's own pages aren't served to the network");
    ok(await get(`${base}/p/${token}/..%2f..%2fmain.cjs`) === 404 && await get(`${base}/p/${token}/../phone-main.cjs`) === 404, "no way out of the phone folder");
    await js(`document.querySelector('#phonebtn').click()`); await sleep(400);
    if (shots) { win.moveTop(); await sleep(500); require("node:fs").writeFileSync(require("node:path").join(shots, "dialog.png"), (await wc.capturePage()).toPNG()); }
    ok(await js(`document.querySelector('#phonedlg').open && !!document.querySelector('#phoneqr svg') && document.querySelector('#phoneurl').textContent.includes('/p/')`), "the dialog shows the QR code and link");
    await js(`document.querySelector('#phoneclose').click()`);

    const phone = new BrowserWindow({ show: false, width: 844, height: 390, webPreferences: { backgroundThrottling: false } });
    const pj = (s) => phone.webContents.executeJavaScript(s);
    await phone.loadURL(lan.url);
    ok(await until(`document.querySelector('#dot').classList.contains('ok')`, 10000, pj), "the phone page connects over the WebSocket");
    if (shots) {
      const fsx = require("node:fs"), px = require("node:path");
      await pj(`document.querySelector('#mod').dispatchEvent(new PointerEvent("pointerdown", { pointerId: 9, bubbles: true, clientX: document.querySelector('#mod').getBoundingClientRect().left + 10, clientY: document.querySelector('#mod').getBoundingClientRect().top + 60 }))`);
      await pj(`document.querySelectorAll('#keys [data-note="52"], #keys [data-note="55"], #keys [data-note="59"]').forEach((k) => k.classList.add('down'))`); await sleep(300);
      fsx.writeFileSync(px.join(shots, "phone-keys.png"), (await phone.webContents.capturePage()).toPNG());
      await pj(`document.querySelectorAll('.down').forEach((k) => k.classList.remove('down')); document.querySelector('#tabs [data-tab="pads"]').click(); document.querySelectorAll('.pad')[5].classList.add('down')`); await sleep(300);
      fsx.writeFileSync(px.join(shots, "phone-pads.png"), (await phone.webContents.capturePage()).toPNG());
      phone.setSize(390, 844); await sleep(400);
      await pj(`document.querySelectorAll('.down').forEach((k) => k.classList.remove('down')); document.querySelector('#tabs [data-tab="keys"]').click()`); await sleep(300);
      fsx.writeFileSync(px.join(shots, "phone-portrait.png"), (await phone.webContents.capturePage()).toPNG());
      phone.setSize(844, 390); await pj(`document.querySelector('#tabs [data-tab="keys"]').click()`); await sleep(300);
    }
    ok(await until(`document.querySelector('#phonebtn').textContent.includes('· 1')`), "the app shows one phone", await js(`document.querySelector('#phonebtn').textContent`));
    const tap = (sel, type, id = 1, dy = 0.7) => pj(`(() => { const e = document.querySelector(${JSON.stringify(sel)}), r = e.getBoundingClientRect();
      ${type === "pointerdown" ? "e" : "window"}.dispatchEvent(new PointerEvent("${type}", { pointerId: ${id}, bubbles: true, clientX: r.left + r.width / 2, clientY: r.top + r.height * ${dy}, isPrimary: true }));
      return Date.now(); })()`);
    // a note's trip: tap on the phone page, the main window marks the key down
    const trips = [];
    for (let i = 0; i < 10; i++) {
      await js(`window.__t = 0; window.__o?.disconnect(); window.__o = new MutationObserver(() => { if (!window.__t && document.querySelector('#keys [data-note="48"]')?.classList.contains('down')) window.__t = Date.now(); }); window.__o.observe(document.querySelector('#keys'), { subtree: true, attributes: true, childList: true })`);
      const t0 = await tap('#keys [data-note="48"]', "pointerdown");
      await until(`window.__t > 0`, 2000);
      const t1 = await js(`window.__t`);
      if (t1) trips.push(t1 - t0);
      await tap('#keys [data-note="48"]', "pointerup"); await until(`!document.querySelector('#keys [data-note="48"]').classList.contains('down')`, 2000);
    }
    trips.sort((a, b) => a - b);
    ok(trips.length === 10, "phone key C3 plays in the app, 10 times out of 10", `median ${trips[5]} ms, worst ${trips[9]} ms (tap to key lit, including the app's own drawing)`);
    ok(!(await isDown(48)), "and lets go");
    ok(await js(`document.querySelector('#lastin').title`) === "from " + (await pj(`deviceName()`)), "it arrives as its own controller", await js(`document.querySelector('#lastin').title`));
    // two fingers, then one slides
    await tap('#keys [data-note="48"]', "pointerdown", 1); await tap('#keys [data-note="52"]', "pointerdown", 2);
    await sleep(150); ok(await isDown(48) && await isDown(52), "two fingers, two notes");
    await pj(`(() => { const r = document.querySelector('#keys [data-note="55"]').getBoundingClientRect(); document.querySelector('#keys').dispatchEvent(new PointerEvent("pointermove", { pointerId: 2, bubbles: true, clientX: r.left + r.width / 2, clientY: r.top + r.height * .8 })); })()`);
    await sleep(150); ok(await isDown(48) && !(await isDown(52)) && await isDown(55), "a finger slides from E3 to G3");
    await tap("#keys", "pointerup", 1); await tap("#keys", "pointerup", 2); await sleep(150);
    ok(!(await isDown(48)) && !(await isDown(55)), "both let go");
    // bend strip springs back
    await tap("#bend", "pointerdown", 3, 0.1); await sleep(150);
    ok(await js(`document.querySelector('#bend').classList.contains('lit')`), "the bend strip bends");
    await pj(`document.querySelector('#bend').dispatchEvent(new PointerEvent("pointerup", { pointerId: 3, bubbles: true }))`); await sleep(150);
    ok(!(await js(`document.querySelector('#bend').classList.contains('lit')`)), "and springs back");
    // pads: notes 36-51 on channel 10
    await pj(`document.querySelector('#tabs [data-tab="pads"]').click()`); await sleep(100);
    await js(`document.querySelector('#lastin').textContent = ''`);
    await tap('.pad[data-note="36"]', "pointerdown", 4); await sleep(150);
    const last = await js(`document.querySelector('#lastin').textContent`);
    ok(last.startsWith("note C2 (36) on · ch 10"), "pad 1 sends note 36 on channel 10", last);
    await tap('.pad[data-note="36"]', "pointerup", 4);
    await pj(`document.querySelector('#tabs [data-tab="keys"]').click()`); await sleep(100);
    // a phone that disappears mid-note: the app lets go
    await tap('#keys [data-note="50"]', "pointerdown", 5); await sleep(150);
    ok(await isDown(50), "holding D3 on the phone");
    phone.destroy();
    ok(await until(`!document.querySelector('#keys [data-note="50"]').classList.contains('down')`, 12000), "the phone vanishes: D3 is let go");
    ok(await until(`document.querySelector('#phonebtn').textContent === 'Phone'`), "and the app shows no phone");

    // New link: old phones are cut off and can't come back
    const p2 = new BrowserWindow({ show: false, width: 844, height: 390 });
    const p2j = (s) => p2.webContents.executeJavaScript(s);
    await p2.loadURL(lan.url);
    ok(await until(`document.querySelector('#dot').classList.contains('ok')`, 10000, p2j), "a phone connects again");
    const st2 = await js(`fwsynthNative.phone.renew()`);
    ok(await until(`!document.querySelector('#dot').classList.contains('ok')`, 5000, p2j), "New link disconnects it");
    await sleep(1500);
    ok(!(await p2j(`document.querySelector('#dot').classList.contains('ok')`)), "and its old link can't reconnect");
    ok(await get(`${base}/p/${token}/`) === 404, "the old link is dead");
    const newUrl = (st2.urls.find((u) => u.ip === lan.ip) || st2.urls[0]).url;
    ok(newUrl !== lan.url && await get(newUrl) === 200, "the new link works");
    p2.destroy();

    // the assistant knows both, and can show the code
    const pc = await js(`fwsynthAgent.call("phone_controller", { action: "status" })`);
    ok(pc.result?.on && pc.result.links.some((l) => l.url === newUrl), "assistant: phone_controller status gives the link", pc.error || "");
    const wi = await js(`fwsynthAgent.call("what_is", { thing: "play with my computer keyboard" })`);
    ok(JSON.stringify(wi.result || {}).includes("Computer keyboard"), "assistant: what_is knows the computer keyboard", wi.error || "");
    const wp = await js(`fwsynthAgent.call("what_is", { thing: "use my phone as a midi controller" })`);
    ok(JSON.stringify(wp.result || {}).includes("QR"), "assistant: what_is knows the phone", wp.error || "");
    // Off: nothing listens
    st = await js(`fwsynthNative.phone.set(false)`);
    ok(!st.running && !st.urls.length, "turned off");
    ok(await get(newUrl) === 0, "nothing answers on the network");
  } catch (e) { console.log("FAIL:", e.stack || e.message); fails++; }
  console.log(fails ? `${fails} failed` : "all passed");
  app.exit(fails ? 1 : 0);
}));
