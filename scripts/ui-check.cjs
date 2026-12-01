// End-to-end regressions in an isolated Electron profile. Uses a fake audio input.
//   npm run test:ui
process.env.FWSYNTH_TEST = '1';
const { app } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
app.commandLine.appendSwitch('use-fake-device-for-media-stream');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
const profile = fs.mkdtempSync(path.join(app.getPath('temp'), 'synthforge-ui-'));
const errors = [];
let checks = 0;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const watchdog = setTimeout(() => { console.error('FAIL: UI check timed out'); app.exit(1); }, 65000);
app.on('web-contents-created', (_event, wc) => wc.on('console-message', (_e, level, message) => { if (level >= 3) errors.push(message); }));
app.on('browser-window-created', (_event, win) => {
  win.webContents.setAudioMuted(true);
  win.webContents.setBackgroundThrottling(false);
  win.webContents.once('did-finish-load', async () => {
    const wc = win.webContents;
    const js = source => wc.executeJavaScript(source);
    const until = async (source, timeout = 15000) => {
      const end = Date.now() + timeout;
      while (Date.now() < end) { if (await js(source)) return; await sleep(60); }
      throw new Error('Timed out waiting for: ' + source);
    };
    const check = async (name, fn) => { await fn(); checks++; console.log('PASS:', name); };
    const snapshot = () => js(`document.querySelector('#engine').contentWindow.fwsynthDx7.snapshot()`);
    const saveAs = name => js(`fwsynth.perf().saveAs(${JSON.stringify(name)}).id`);
    const shot = async name => {
      win.moveTop();
      wc.invalidate();
      await sleep(500); // let Chromium submit the frame after layout changes
      const img = await wc.capturePage();
      assert.ok(!img.isEmpty(), 'screenshot is not empty');
      fs.writeFileSync(path.join(__dirname, '..', name), img.toPNG());
    };
    let failed = false;
    try {
      await until(`!!window.fwsynth`);
      await js(`document.querySelector('#modes [data-mode="dx7"]').click()`);
      await until(`!!document.querySelector('#engine').contentWindow.fwsynthDx7?.snapshot()`);
      await check('metronome is audible only on Hear on and stays out of the virtual output', async () => {
        await until(`!!document.querySelector('#engine').contentWindow.fwsynthFinal && document.querySelector('#hearon').options.length>0`);
        await js(`fwsynth.metronome().set({bpm:240,beats:3,volume:50});document.querySelector('#metrotoggle').click()`);
        await until(`fwsynth.metronome().state().running`);
        const levels = await js(`(async () => {
          const m=fwsynth.metronome(), record=document.querySelector('#engine').contentWindow.fwsynthFinal;
          const monitor=m.ctx.createAnalyser();monitor.fftSize=1024;m.output.connect(monitor);
          const send=record.context.createMediaStreamDestination();record.connect(send);
          const source=record.context.createMediaStreamSource(send.stream), recording=record.context.createAnalyser();recording.fftSize=1024;source.connect(recording);
          let click=0, virtual=0;
          const a=new Float32Array(1024), b=new Float32Array(1024);
          for(let i=0;i<45;i++) {monitor.getFloatTimeDomainData(a);recording.getFloatTimeDomainData(b);for(const v of a)click=Math.max(click,Math.abs(v));for(const v of b)virtual=Math.max(virtual,Math.abs(v));await new Promise(r=>setTimeout(r,25));}
          m.output.disconnect(monitor);record.disconnect(send);source.disconnect();send.stream.getTracks().forEach(t=>t.stop());
          return {click,virtual,separate:m.ctx!==record.context,sink:m.state().sinkId,expected:document.querySelector('#hearon').value};
        })()`);
        assert.ok(levels.click>0.02, JSON.stringify(levels));
        assert.ok(levels.virtual<0.000001, JSON.stringify(levels));
        assert.equal(levels.separate,true);assert.equal(levels.sink,levels.expected);
        await js(`window.__metroContext=fwsynth.metronome().ctx;document.querySelector('#refreshfw').click()`);
        await until(`!document.querySelector('#refreshfw').disabled && !!document.querySelector('#engine').contentWindow.fwsynthDx7?.snapshot()`);
        assert.equal(await js(`fwsynth.metronome().state().running && fwsynth.metronome().ctx===__metroContext`),true);
        await js(`document.querySelector('#metrotoggle').click();fwsynth.metronome().set({bpm:120,beats:4,volume:30})`);
        assert.equal(await js(`fwsynth.metronome().state().running`),false);
      });
      let edited, editedId;
      await check('DX7 sliders retain their nodes and focus during edits and MIDI updates', async () => {
        const result = await js(`(() => {
          const d=document.querySelector('#engine').contentWindow.document;
          const s=d.querySelector('#voice [data-param="algorithm"] input'), op=d.querySelector('#ops .op input');
          s.focus();s.value='32';s.dispatchEvent(new Event('input',{bubbles:true}));
          const focused=d.activeElement===s;
          fwsynth.handle([0xb0,3,100], 'Test keyboard');
          return {connected:s.isConnected,focused,opConnected:op.isConnected};
        })()`);
        assert.deepEqual(result, { connected: true, focused: true, opConnected: true });
        await until(`document.querySelector('#engine').contentWindow.fwsynthDx7.snapshot().params.operators[0].freqFine!==0`);
        await js(`(() => {const d=document.querySelector('#engine').contentWindow.document;
          for(const [sel,value] of [['#ops .op [data-param="rate0"] input',17],['#voice [data-param="reverb"] input',61],['#voice [data-param="volume"] input',73]]) {
            const input=d.querySelector(sel);input.value=value;input.dispatchEvent(new Event('input',{bubbles:true}));
          } d.querySelectorAll('#ops .op button')[2].click();})()`);
        edited = await snapshot();
        assert.equal(edited.params.algorithm, 32);
        assert.equal(edited.params.operators[0].rates[0], 17);
        assert.equal(edited.params.operators[2].enabled, false);
      });
      await check('performance recall restores the edited voice, operator states, and internal mix', async () => {
        editedId = await saveAs('Edited voice');
        const saved = await js(`fwsynth.perf().list().find(p=>p.id===${JSON.stringify(editedId)}).data.dx7`);
        assert.deepEqual(saved.params, edited.params);
        await js(`document.querySelector('#engine').contentWindow.fwsynthDx7.restore({bank:0,preset:1})`);
        await js(`fwsynth.perf().load(${JSON.stringify(editedId)})`);
        const recalled = await snapshot();
        assert.deepEqual(recalled.params, edited.params); assert.deepEqual(recalled.ui, edited.ui);
      });
      await check('latency restart preserves the edited DX7 voice', async () => {
        await js(`new Promise(resolve=>{document.querySelector('#engine').addEventListener('load',resolve,{once:true});document.querySelector('#latency').dispatchEvent(new Event('change'));})`);
        await until(`document.querySelector('#engine').contentWindow.fwsynthDx7?.snapshot()?.params.algorithm===32`);
        assert.deepEqual((await snapshot()).params, edited.params);
      });
      await check('saved edited performances survive an app page reload', async () => {
        const reloaded = new Promise(resolve => wc.once('did-finish-load', resolve));
        wc.reload(); await reloaded;
        await until(`!!window.fwsynth && !!document.querySelector('#engine').contentWindow.fwsynthDx7?.snapshot()`);
        await js(`fwsynth.perf().load(${JSON.stringify(editedId)})`);
        const recalled = await snapshot();
        assert.deepEqual(recalled.params, edited.params); assert.deepEqual(recalled.ui, edited.ui);
      });
      await check('normal button activation and keyboard knob adjustment work', async () => {
        const before = (await snapshot()).preset;
        await js(`document.querySelector('.mi[data-t="preset:1"]').click()`);
        await until(`document.querySelector('#engine').contentWindow.fwsynthDx7.snapshot().preset===${(before + 1) % 32}`);
        await js(`(() => {const c=document.querySelector('.mi[data-t="p:algorithm"]');c.dispatchEvent(new KeyboardEvent('keydown',{key:'End',bubbles:true}));})()`);
        await until(`document.querySelector('#engine').contentWindow.fwsynthDx7.snapshot().params.algorithm===32`);
        assert.equal(await js(`document.querySelector('.mi[data-t="p:algorithm"]').getAttribute('aria-valuenow')`), '127');
        win.focus(); wc.focus();
        await sleep(120); // Windows delivers window activation asynchronously.
        assert.equal(await js(`document.querySelector('.mi[data-t="preset:1"]').focus();document.activeElement.dataset.t`), 'preset:1');
        wc.sendInputEvent({type:'keyDown',keyCode:'Return'});
        wc.sendInputEvent({type:'char',keyCode:'\r'});
        wc.sendInputEvent({type:'keyUp',keyCode:'Return'});
        await until(`document.querySelector('#engine').contentWindow.fwsynthDx7.snapshot().preset===${(before + 2) % 32}`);
      });
      await check('shared notes stay held until every controller and channel releases', async () => {
        assert.equal(await js(`(() => {fwsynth.handle([0x90,60,100],'A');fwsynth.handle([0x90,60,100],'B');fwsynth.handle([0x80,60,0],'A');return document.querySelector('#keys [data-note="60"]').classList.contains('down');})()`), true);
        await js(`fwsynth.handle([0x80,60,0],'B')`);
        assert.equal(await js(`document.querySelectorAll('#keys .down').length`), 0);
        assert.equal(await js(`(() => {fwsynth.handle([0x90,64,100],'A');fwsynth.handle([0x91,64,100],'A');fwsynth.handle([0x80,64,0],'A');return document.querySelector('#keys [data-note="64"]').classList.contains('down');})()`), true);
        await js(`document.querySelector('#panicbtn').click()`);
        assert.equal(await js(`document.querySelectorAll('#keys .down').length`), 0);
      });
      await check('learning remembers the controller and routes only its messages', async () => {
        await js(`document.querySelector('.mi[data-t="mute:1"]').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true}));fwsynth.handle([0xc0,3],'Foot controller')`);
        assert.deepEqual(await js(`fwsynth.binds().dx7['mute:1']`), {kind:'pc',ch:0,num:3,dev:'Foot controller'});
        const on = (await snapshot()).params.operators[0].enabled;
        await js(`fwsynth.handle([0xc0,3],'Other controller')`);await sleep(80);
        assert.equal((await snapshot()).params.operators[0].enabled, on);
        await js(`fwsynth.handle([0xc0,3],'Foot controller')`);
        await until(`document.querySelector('#engine').contentWindow.fwsynthDx7.snapshot().params.operators[0].enabled===${!on}`);
      });
      await check('1280x720 layout leaves room for instrument and Controls, with effects open or closed', async () => {
        win.setSize(1280,720);await sleep(120);
        const heights = () => js(`({workspace:document.querySelector('#workspace').clientHeight,controls:document.querySelector('#deck').clientHeight,keyboard:document.querySelector('#kbd').getBoundingClientRect().bottom,viewport:innerHeight})`);
        const closed = await heights();
        assert.ok(closed.workspace >= 350, JSON.stringify(closed));
        assert.ok(closed.controls >= 350, JSON.stringify(closed));
        await js(`document.querySelector('#sec-board .secbtn').click();fwsynth.board().add('post','delay')`);await sleep(100);
        const open = await heights();
        assert.ok(open.workspace >= 180, JSON.stringify(open));assert.ok(open.controls >= 180, JSON.stringify(open));
        assert.ok(open.keyboard <= open.viewport + 1, 'keyboard remains in the viewport');
        assert.equal(await js(`document.querySelector('#sec-board').classList.contains('closed')`), false, 'the section header opens the pedalboard');
        await js(`document.querySelector('#sec-amp .secbtn').click();document.querySelector('#sec-board .secbtn').click()`);
        assert.equal(await js(`document.querySelector('#sec-amp').classList.contains('closed') && document.querySelector('#sec-board').classList.contains('closed')`), true);
        await until(`/of 1 on|1 of 1/.test(document.querySelector('#sec-board .secsum').textContent)`, 3000);
        assert.equal(await js(`JSON.parse(localStorage.getItem('fwsynth.sec.board'))`), false, 'folded sections are remembered');
        assert.match(await js(`document.querySelector('#sec-engine .secsum').textContent`), /6 operators/);
        await js(`document.querySelector('#engine').scrollIntoView({block:'start'});document.querySelector('#engine').contentDocument.querySelector('.fold[data-fold="ops"]').click()`);
        await until(`document.querySelector('#engine').contentDocument.querySelector('#f-ops').classList.contains('closed')`, 2000);
        await until(`parseInt(document.querySelector('#engine').style.height) < 400`, 4000);
        assert.ok(await js(`parseInt(document.querySelector('#engine').style.height) < 400`), 'the DX7 page shrinks when its operators fold');
        await js(`document.querySelector('#engine').contentDocument.querySelector('.fold[data-fold="ops"]').click()`);
        await shot('ui-check.png');
      });
      await check('Setup exposes routing, controllers and the TONE3000 key dialog', async () => {
        await js(`document.querySelector('#settingsbtn').click();document.querySelector('#ctlbtn').click()`);
        assert.equal(await js(`document.querySelector('#settingsdlg').open && !document.querySelector('#ctlmenu').hidden`), true);
        await js(`document.querySelector('#t3kkeybtn').click()`);
        assert.equal(await js(`document.querySelector('#t3kkey').open`), true);
        await js(`document.querySelector('#t3kkey').close();document.querySelector('#settingsclose').click()`);
      });
      await check('aux input has a separate working chain', async () => {
        await js(`document.querySelector('#auxon').click()`);
        await until(`fwsynth.fx()?.aux?.live===true`);
        await js(`document.querySelector('#chainsel [data-chain="aux"]').click();fwsynth.board().add('pre','drive')`);
        const sound = await js(`fwsynth.sound().snapshot()`);
        assert.equal(sound.chains.aux.board.pre[0].type, 'drive');
        assert.equal(sound.chains.synth.board.post[0].type, 'delay');
        await js(`document.querySelector('#auxon').click()`);
      });
      await check('microphone cleanup enables noise suppression automatically and can be bypassed', async () => {
        await js(`document.querySelector('#auxdev').selectedOptions[0].dataset.microphone='true';document.querySelector('#auxon').click()`);
        await until(`fwsynth.fx()?.aux?.cleanup?.enabled===true`);
        assert.equal(await js(`fwsynth.sound().inputConstraints().noiseSuppression`),true);
        assert.equal(await js(`fwsynth.sound().inputConstraints().autoGainControl`),false);
        assert.equal(await js(`fwsynth.sound().snapshot().aux.cleanup`),'auto');
        await js(`if(document.querySelector('#sec-amp').classList.contains('closed'))document.querySelector('#sec-amp .secbtn').click();document.querySelector('#auxbox').scrollIntoView({block:'center'});document.querySelector('#metrosettings').click()`);
        await shot('ui-check.png');
        await js(`document.querySelector('#metrosettings').click()`);
        await js(`document.querySelector('#auxcleanup').value='off';document.querySelector('#auxcleanup').dispatchEvent(new Event('change'))`);
        await until(`fwsynth.fx()?.aux?.cleanup?.enabled===false && fwsynth.sound().inputConstraints().noiseSuppression===false`);
        await js(`document.querySelector('#auxdev').selectedOptions[0].dataset.microphone='false';document.querySelector('#auxcleanup').value='on';document.querySelector('#auxcleanup').dispatchEvent(new Event('change'))`);
        await until(`fwsynth.fx()?.aux?.cleanup?.enabled===true`);
        assert.equal(await js(`fwsynth.sound().inputConstraints().noiseSuppression`),true);
        await js(`document.querySelector('#auxon').click();document.querySelector('#auxcleanup').value='auto';document.querySelector('#auxcleanup').dispatchEvent(new Event('change'))`);
      });
      await check('voice filters reduce rumble, hiss and idle noise while passing speech-level sound', async () => {
        const result=await js(`(async()=>{
          const {createVoiceCleanup}=await import('/voice-cleanup.js');
          const ctx=new OfflineAudioContext(1,96000,48000), clean=await createVoiceCleanup(ctx,new URL('/fx/voice-gate-worklet.js',location.href).href);
          const frequencies=new Float32Array([20,1000,20000]),mag=new Float32Array(3),phase=new Float32Array(3);
          clean.rumble.getFrequencyResponse(frequencies,mag,phase);const low=mag[0];clean.hiss.getFrequencyResponse(frequencies,mag,phase);const high=mag[2];
          const buffer=ctx.createBuffer(1,96000,48000),data=buffer.getChannelData(0);
          for(let i=0;i<data.length;i++)data[i]=(i<24000?0.1:0.0004)*Math.sin(i*2*Math.PI*440/48000);
          const src=ctx.createBufferSource();src.buffer=buffer;src.connect(clean.input);clean.output.connect(ctx.destination);src.start();
          const samples=(await ctx.startRendering()).getChannelData(0);
          const rms=(a,b)=>{let sum=0;for(let i=a;i<b;i++)sum+=samples[i]*samples[i];return Math.sqrt(sum/(b-a));};
          const speech=rms(8000,20000),idle=rms(80000,94000);clean.dispose();return {low,high,speech,idle};
        })()`);
        assert.ok(result.low<0.1 && result.high<0.1,JSON.stringify(result));
        assert.ok(result.speech>0.03,JSON.stringify(result));
        assert.ok(result.idle<0.00002,JSON.stringify(result));
      });
      await check('saved-sound navigation and Live mode work without a Performance panel', async () => {
        const second = await saveAs('Second sound');
        assert.equal(await js(`document.querySelector('#sec-perf')`), null);
        await js(`fwsynth.perf().load(${JSON.stringify(editedId)})`);
        await js(`fwsynth.perf().step(1)`);
        assert.equal(await js(`fwsynth.perf().current()`), second);
        await js(`document.documentElement.requestFullscreen=()=>Promise.resolve();document.querySelector('#livebtn').click()`);
        assert.equal(await js(`document.querySelector('#live').hidden`), false);
        assert.equal(await js(`document.querySelectorAll('#livelist .tile').length`), 2);
        await shot('ui-live.png');
        await js(`document.querySelector('#liveexit').click()`);
      });
      await check('Community mode runs and a DX7 performance restores across the mode change', async () => {
        await js(`document.querySelector('#modes [data-mode="fm1"]').click()`);
        await until(`document.querySelector('#fw').options.length>1 && document.querySelector('#lcdnote').textContent===''`,25000);
        assert.ok(await js(`document.querySelectorAll('#menu .grp').length>=4`));
        await js(`fwsynth.perf().load(${JSON.stringify(editedId)})`);
        assert.deepEqual((await snapshot()).params, edited.params);
      });
      await check('Refresh firmware restarts the same firmware; Reset clears the knobs', async () => {
        await js(`document.querySelector('#modes [data-mode="fm1"]').click()`);
        await until(`document.body.classList.contains('mode-fm1') && document.querySelector('#lcdnote').textContent===''`, 25000);
        assert.equal(await js(`document.querySelector('#refreshfw').textContent`), '↻ Refresh firmware');
        const fw = await js(`document.querySelector('#fw').value`);
        await js(`document.querySelector('#lcdnote').textContent='x';document.querySelector('#refreshfw').click()`);
        await until(`document.querySelector('#lcdnote').textContent==='' && !document.querySelector('#refreshfw').disabled`, 25000);
        assert.equal(await js(`document.querySelector('#fw').value`), fw);
        await js(`fwsynth.handle([0xb0,1,100])`);
        await js(`document.querySelector('#resetmap').click()`);
        assert.equal(await js(`[...document.querySelectorAll('#menu .mi.knob')].filter(m=>!m.dataset.t.startsWith('g:')&&!m.dataset.t.startsWith('pb:')&&m.style.getPropertyValue('--v')).length`), 0);
      });
      await check('offline worker is active and there are no renderer errors', async () => {
        await until(`navigator.serviceWorker.getRegistration().then(r=>r?.active?.state==='activated')`);
        assert.deepEqual(errors, []);
      });
    } catch(error) {
      failed = true;console.error('FAIL:', error.stack);
    } finally {
      clearTimeout(watchdog);
      if(errors.length) console.error('Renderer errors:', errors.join('\n'));
      console.log(`${checks} UI checks passed`);
      app.exit(failed || errors.length ? 1 : 0);
    }
  });
});
require('../main.cjs');
app.setPath('userData', profile);
