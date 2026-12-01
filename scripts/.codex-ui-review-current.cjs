process.env.FWSYNTH_TEST = '1';
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const logPath = path.join(__dirname, '.codex-ui-review.log');
const log = (...x) => fs.appendFileSync(logPath, x.map(v => typeof v === 'string' ? v : JSON.stringify(v)).join(' ') + '\n');
fs.writeFileSync(logPath, 'AUDIT_STARTED\n');
app.commandLine.appendSwitch('use-fake-device-for-media-stream');
app.commandLine.appendSwitch('disable-background-timer-throttling');
const folder = fs.mkdtempSync(path.join(app.getPath('temp'), 'synthforge-review-'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const errors = [];
app.on('web-contents-created', (_e, wc) => wc.on('console-message', (_ev, level, message) => { if (level >= 3) errors.push(message); }));
app.on('browser-window-created', (_e, win) => {
  win.hide(); win.webContents.setAudioMuted(true); win.webContents.setBackgroundThrottling(false);
  win.webContents.once('did-finish-load', async () => {
    const js = s => win.webContents.executeJavaScript(s);
    const until = async s => { for (let i=0;i<80;i++) { if(await js(s)) return; await sleep(100); } throw Error('Timed out: '+s); };
    try {
      await until('!!window.fwsynth'); log('SHELL_READY');
      await js(`document.querySelector('#modes [data-mode="dx7"]').click()`);
      await until(`!!document.querySelector('#engine').contentWindow.document.querySelector('#ops .op input')`);
      await sleep(500); log('DX7_READY');
      log('SLIDER',await js(`(() => {const d=document.querySelector('#engine').contentWindow.document,s=d.querySelector('#voice input');s.focus();s.value=s.value==='32'?'31':'32';s.dispatchEvent(new Event('input',{bubbles:true}));return {mounted:s.isConnected,focus:d.activeElement===s,algorithm:d.querySelector('#alg').textContent};})()`));
      await js(`document.querySelector('#perfnew').click()`);
      await until(`!!document.querySelector('#askdlg[open]')`);
      await js(`document.querySelector('#askdlg input').value='Review edited DX7';document.querySelector('#askdlg').close('ok')`);
      await sleep(100);
      const id = await js(`document.querySelector('#perfsel').value`);
      log('SAVED_DX7',await js(`fwsynth.perf().list()[0].data.dx7`));
      await js(`document.querySelector('#latency').dispatchEvent(new Event('change'))`);
      await until(`!!document.querySelector('#engine').contentWindow.document.querySelector('#ops .op input')`);
      await sleep(300);
      await js(`fwsynth.perf().load(${JSON.stringify(id)})`);await sleep(300);
      log('RESTORED_ALGORITHM',await js(`document.querySelector('#engine').contentWindow.document.querySelector('#alg').textContent`));
      const rects=`(() => {const r=s=>{const e=document.querySelector(s),b=e.getBoundingClientRect();return {height:Math.round(b.height),top:Math.round(b.top),scroll:e.scrollHeight,client:e.clientHeight};};return {viewport:[innerWidth,innerHeight],header:r('body>header'),presets:r('#perfbar'),fx:r('#fxbar'),engine:r('#engine'),stage:r('#stage'),keyboard:r('#kbd')};})()`;
      log('DX7_LAYOUT',await js(rects));
      win.setSize(1280,720);await sleep(200);log('SMALL_LAYOUT',await js(rects));
      log('ERRORS',errors); log('DONE');app.exit(0);
    } catch(e) {log('FAILED',e.stack);app.exit(1);}
  });
});
require('../main.cjs');
app.setPath('userData',folder);
setTimeout(()=>{log('WATCHDOG');app.exit(2);},25000);
