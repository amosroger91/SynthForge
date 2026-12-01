// TONE3000 key field: refuses a secret key, saves a publishable one, removes it (test data folder).
//   npx electron scripts/key-check.cjs        (saves key-check.png with the dialog open)
process.env.FWSYNTH_TEST = "1";
const { app } = require("electron");
const fs = require("node:fs");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [];
app.on("web-contents-created", (_e, wc) => wc.on("console-message", (_ev, level, msg, line, src) => { if (level >= 3) errors.push(`${src}:${line} ${msg}`); }));
require("../main.cjs");
app.on("browser-window-created", (_e, win) => win.webContents.once("did-finish-load", async () => {
  const wc = win.webContents, js = (s) => wc.executeJavaScript(s);
  try {
    await sleep(3000);
    await js(`window.fwsynthNative.t3kSetKey("")`);
    await js(`location.reload()`).catch(() => {}); await sleep(3000);
    const btn = () => js(`document.querySelector("#t3kkeybtn").textContent`);
    console.log("button, no key:", await btn());
    await js(`document.querySelector("#t3kkeybtn").click()`); await sleep(400);
    const type = async (k) => { await js(`(() => { const d = document.querySelector("#t3kkey"); d.querySelector(".key").value = ${JSON.stringify(k)}; d.querySelector(".save").click(); })()`); await sleep(500); };
    await type("t3k_cs_abcdefghijkl");
    console.log("secret key:", await js(`document.querySelector("#t3kkey .msg").textContent`), "· dialog still open:", await js(`document.querySelector("#t3kkey").open`));
    win.moveTop(); await sleep(300);
    let img; for (let i = 0; i < 10 && (!img || img.isEmpty()); i++) { if (i) await sleep(400); img = await wc.capturePage(); }
    fs.writeFileSync("key-check.png", img.toPNG());
    await type("pk_test_fwsynth_123456");
    console.log("publishable key: dialog open:", await js(`document.querySelector("#t3kkey").open`), "· button:", await btn(), "· hint:", await js(`document.querySelector("#hint").textContent`));
    console.log("saved file:", fs.readFileSync(require("node:path").join(app.getPath("userData"), "tone3000.json"), "utf8").replace(/\s+/g, " "));
    console.log("configured:", await js(`window.fwsynthNative.t3kConfigured()`), "· key back to page:", JSON.stringify(await js(`window.fwsynthNative.t3kKey()`)));
    await js(`document.querySelector("#t3kkeybtn").click()`); await sleep(400);
    await js(`document.querySelector("#t3kkey .clear").click()`); await sleep(500);
    console.log("removed: button:", await btn(), "· configured:", await js(`window.fwsynthNative.t3kConfigured()`));
    console.log("hub credit:", await js(`document.querySelector(".hubcredit").textContent.replace(/\\s+/g, " ").trim()`));
  } catch (e) { console.log("FAILED:", e.message); }
  console.log(errors.length ? "page errors:\n" + errors.join("\n") : "no page errors");
  app.exit(0);
}));
