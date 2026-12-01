<p align="center"><img src="app/brand/logo.png" alt="SynthForge" width="420"></p>

# SynthForge

A desktop synth and live rig, played from **any MIDI controller** (a keyboard, pads, a foot controller, all at once):

- **Community mode:** runs the community firmwares for the M-VAVE FM-1 from
  [The Firmware Hub](https://thefirmwarehub.com/), unmodified, in an emulator. Your controller drives the firmware's
  buttons, encoders and keys, and its screen shows on the side.
- **DX7 mode:** a 6-operator FM synth in the style of the Yamaha DX7. It loads 32-voice `.syx` banks and shows the
  chords you could make from the keys you're holding.
- **Amp and cab:** after the synth comes a sound bar:
  - **Master volume:** 0 to 150 %.
  - **Amp:** a [NAM](https://www.neuralampmodeler.com/) amp model, with Drive.
  - **Cab or room:** an impulse response (IR), with Mix.
  - **Where they come from:** load your own `.nam` and `.wav` files, or browse TONE3000's library in the app.
- **Pedalboard:** 19 stompboxes (compressor, overdrive, fuzz, wah, chorus, phaser, delays, reverbs, EQ, pitch shift
  and more) before the amp or after the cab. Drag them to reorder and save boards.
- **Aux input:** a guitar, bass or any instrument on your audio interface goes through its own amp, cab and pedals
  (**AUX IN** in the sound bar). The synth keeps playing through its chain at the same time, or switch **SYNTH** off
  to use SynthForge as a guitar rig. **SYNTH / AUX IN** at the left of the sound bar picks which chain you edit.
- **Microphone voice cleanup:** select a microphone in **Amp & cab → AUX IN** and turn the input on.
  **Voice cleanup: Auto** recognizes microphone/headset names and enables noise suppression, echo cancellation,
  rumble/hiss filtering, a gentle noise gate, compression and peak control before the aux pedals. Select **On**
  for a microphone connected through an audio interface, or **Off** for the original signal. Instrument inputs
  stay unprocessed in Auto. Cleanup settings are saved with performance presets.
- **Metronome:** the header has on/off and **30–300 BPM**, with beats per bar and a separate click volume under
  **▾**. The first beat is accented. It follows **Hear on** and is excluded from **Send to**, including the virtual
  recording interface. It keeps running through engine and preset changes; Live mode also has a metronome toggle.
  Tempo, meter and click volume are remembered, while playback starts off when the app opens.
- **Saved sounds:** the Assistant can save and recall the whole sound, including edited DX7 operators, both
  effects chains and controller mappings. Previously saved sounds remain available in Live mode.
- **Live mode:** **LIVE** goes full screen with big song tiles, previous / next, master volume and on/off buttons for
  the amp, cab, aux input and every pedal. Arrow keys, Page Up/Down and Space switch too; Esc leaves.
- **Works offline:** firmwares are kept as they download, and **Make available offline** fetches the whole catalog
  ahead of a gig. Amp models, IRs, presets and setlists live in the app already.
- **Record it anywhere:** the installer adds a recording device called **SynthForge**, using VB-Audio's VB-CABLE.
  Pick "SynthForge" as the input in Audacity, a DAW or OBS while you keep hearing it on your speakers ("Hear on").

## Install

Run `SynthForge-setup-<version>.exe`, built with `npm run dist` (see below). Setup installs the app and VB-CABLE.
Windows asks for admin once, and VB-Audio recommends restarting after the driver installs. If you skipped VB-CABLE,
SynthForge shows **Install recording device** in **Setup**.

## TONE3000 library

**Browse** in the sound bar opens TONE3000's own picker. You sign in, pick a tone, and SynthForge downloads it.
- **Credits shown:** each tone shows its creator, licence and artwork.
- **Key needed:** browsing needs a TONE3000 API **publishable key**. Enter it under **🔑 TONE3000 key** in
  **Setup**. To create one, sign in at <https://www.tone3000.com/settings>. If it asks for a redirect URI, give it
  `http://127.0.0.1:47831/tone3000/callback`.
- **Never the secret key:** the secret key (`t3k_cs_…`) must never go into the app, and SynthForge refuses it.

## Assistant

**✦ Assistant** in the header opens a chat beside the instrument. Ask what anything is, or tell it what to do:

- **"What is the little screen on the right?"** It knows the whole window: every section, button, knob, menu and
  dialog. It says where each one is (for example **Setup › Send to**), what it does and what it's set to now.
- **"Give me a cranked JCM800 through a Mesa 4x12."** It searches TONE3000 for the amp and cab, downloads the best
  matches and switches them on. Found tones show as cards with their picture, creator and format.
- **"Load a granular firmware for ambient pads."** It finds firmwares by description among hundreds in the catalog.
- **"Add a big hall reverb after the cab and take the drive down."** Pedals, amp, cab, master, aux input, DX7
  patches and every operator setting, controls, saved sounds and Refresh are all within reach.
- **"What chords are in E minor? Play me i–iv–v–i."** It has exact music theory: chord notes, scales and modes, the
  chords of a key, roman-numeral progressions in any key, intervals, and naming the notes you hold. It plays notes,
  melodies, riffs and chord progressions in time, or holds keys down, on the on-screen keyboard.
- **Mono firmwares:** if a firmware plays one note at a time, the assistant is told before it sends a chord. It
  then plays the notes one after another, or suggests a polyphonic firmware or the DX7.

**Which model drives it:** the model button at the top of the panel picks one:
- **Ollama, on this computer:** free and private. If Ollama is installed, SynthForge lists your tool-capable models
  and recommends a Qwen model for your graphics card, from `qwen3.5:0.8b` up to `qwen3.8:27b`. It downloads that
  model with one click. SynthForge never installs Ollama itself: get it from <https://ollama.com/download>.
- **Claude, ChatGPT or Gemini:** paste an API key. Keys stay in the app's main process, encrypted with the system
  keychain, and never reach the page.
- **Any OpenAI-compatible server:** LM Studio, llama.cpp, vLLM and the like. Give its base URL.

**From other apps (MCP):** Claude Desktop, Claude Code or any MCP client can drive SynthForge with the same tools
while the app is running. In the model settings, open **Use from Claude Desktop, Claude Code or any MCP client**. Then
either **Copy MCP config (JSON)** into the client's MCP settings, or run the copied **Claude Code command**. The
server is `mcp/synthforge-mcp.cjs`. It reaches the running app over a local connection that needs a per-install
token, and web pages can't use it. Each call an MCP client makes shows in the chat as a dashed chip.

`npx electron scripts/agent-check.cjs [ollama-model]` tests every tool, the MCP bridge and the panel. Given an
Ollama model name, it also runs a real chat turn with that model.

## Controllers and controls

SynthForge listens to every MIDI controller you plug in. **Controllers** in **Setup** lists them; untick one to
leave it to another program (on Windows, one program at a time can open a MIDI input).

Everything SynthForge can do is an item under **Controls**: the FM-1's buttons and encoders, the DX7's parameters
and patch switching, every pedal's knobs and footswitch, the amp, cab, aux input, master volume, previous / next
preset and live mode. An item lights up while its control is pressed, and shows what it's bound to.

- **Bind a control:** right-click the item (or click **Learn**, then the item), then move or hit the knob, fader,
  pad, key or switch. Knob items take a CC; button items take a note, a CC or a program change.
- **Unbind:** right-click it, then press Backspace.
- **What did my controller send?** The line next to **Controls** shows the last MIDI message and what it did.
- **Foot controllers:** an M-VAVE Chocolate or any MIDI footswitch works the same way: bind its switches to
  Next / Previous preset, a pedal's on/off, the amp or the aux input. A binding remembers which controller it came
  from, so two controllers can send the same message without clashing.
- **Click and drag:** button items press with the mouse; knob items turn by dragging sideways or with the wheel.
- **Keyboard:** Tab to a control; Enter or Space presses a button. Arrow keys adjust knob items, Page Up/Down
  take larger steps, and Home/End reach the limits. **Controls** in the header opens the DX7 mapping panel.
- **The keyboard** at the bottom shows what's held on any controller, with pitch bend, modulation and sustain, and
  plays with the mouse.

Out of the box, the controls start on an Akai MPK Mini's factory layout (knobs CC 1–8, pads notes 36–51 on channel
10). **Reset** goes back to it.

**Firmware-specific settings:**
- **MIDI channel:** firmwares listen on different channels. SynthForge remembers **Ch** per firmware and starts X0X
  on 2. If a key makes no sound, the app says so.
- **Mono or poly:** some firmwares play one note at a time. SynthForge listens and shows **MONO** or **POLY**, and the
  **Mono** button sets it yourself. Holding more keys than a mono firmware can play turns them red.
- **Knob step:** a controller's knob stops at each end and the FM-1's encoders don't, so turning a knob becomes
  encoder clicks. Knob step sets how many MIDI steps make one click.

**Effects** opens the amp, cab, aux settings and pedalboard dock. **Master** and **Notes off** stay in the header.
**Setup** holds controllers, the MIDI channel, audio routing, the TONE3000 key and offline downloads.

**Latency** in **Setup** sets the audio buffer: **lowest** for playing, **balanced** or **safe** if the sound drops
out on a busy computer. It uses Windows' shared audio (WASAPI). ASIO drivers and VST3 plugins need a native audio
engine, which isn't part of SynthForge yet.

Launching SynthForge a second time closes the first window.

## Build from source

Windows, Node 20+, Rust (for the emulator):

```
git clone --depth 1 https://github.com/joakimeriksson/fm1-emu vendor/fm1-emu
git clone --depth 1 https://github.com/mmontag/dx7-synth-js vendor/dx7-synth-js
npm install                # also builds the sound chain (app/fx)
npm run build:dx7
rustup toolchain install stable-x86_64-pc-windows-gnu --profile minimal --target wasm32-unknown-unknown
npm run build:fm1          # fm1-emu -> WebAssembly -> app/fm1, with SynthForge's bridge
npm start
```

**Installer:** unzip VB-Audio's `VBCABLE_Driver_Pack*.zip` (from <https://vb-audio.com/Cable/>), unchanged, into
`installer/vbcable/`, then run `npm run dist`. That writes `dist/SynthForge-setup-<version>.exe`.

**Tests:**
- `npm test` covers the controls mapping, chords and voice counting.
- `npm run test:ui` builds DX7 and FX and checks edited-voice recall, stable sliders, controls, shared notes, the small-window
  layout, saved-sound navigation, live mode, a fake aux input and offline worker activation. It uses an isolated profile and exits
  with a failure status when an assertion fails or a renderer reports an error.
  It also measures the metronome's monitor and recording signals separately and checks microphone cleanup,
  its bypass, and voice filtering using rendered audio samples.
- `npx electron scripts/smoke.cjs [fm1]` drives the app.
- `scripts/fx-check.cjs <model.nam> <ir.wav>` measures the amp/cab/master chain, and `scripts/pedal-check.cjs` the pedalboard.
- `scripts/key-check.cjs` checks the TONE3000 key field, and `scripts/t3k-check.cjs` checks its sign-in callback.

## Credits

SynthForge stands on other people's work. Thank you:

- **[The Firmware Hub](https://thefirmwarehub.com/)**, run by **Sven Trogus** ([zvenson](https://github.com/zvenson),
  Designburg). It collects, mirrors and installs the FM-1 community firmwares that Community mode plays, and it's
  free. If it gave you something, [buy him a coffee](https://paypal.me/zvenson).
- **The firmware authors:** every firmware belongs to its authors under its own licence. SynthForge shows the author,
  licence and source of each one beside it. M-VAVE's own firmware is © M-VAVE.
- **[fm1-emu](https://github.com/joakimeriksson/fm1-emu)** by Joakim Eriksson (MIT): the FM-1 emulator, which runs the
  firmwares unmodified.
- **[dx7-synth-js](https://github.com/mmontag/dx7-synth-js)** by Matt Montag (MIT): the DX7 engine.
- **[TONE3000](https://www.tone3000.com/)**: the amp model and IR library, and
  [neural-amp-modeler-wasm](https://github.com/tone-3000/neural-amp-modeler-wasm) (MIT), the engine that plays NAM
  models. Each tone belongs to its creator under the licence shown with it.
- **[Neural Amp Modeler](https://github.com/sdatkinson/NeuralAmpModelerCore)** by Steven Atkinson (MIT): the NAM
  format and core.
- **[Tone.js](https://tonejs.github.io)** by Yotam Mann and contributors (MIT): the pedalboard's effects.
- **[VB-CABLE](https://vb-audio.com/Cable/)** by VB-Audio Software (Vincent Burel): the virtual audio cable behind the
  "SynthForge" recording device. It's donationware, so please
  [support VB-Audio](https://vb-audio.com/Cable/) if it's useful to you.

M-VAVE, FM-1, Akai and MPK Mini are trademarks of their respective owners. SynthForge isn't affiliated with any of
them.
