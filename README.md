<p align="center"><img src="app/brand/logo.png" alt="SynthForge" width="420"></p>

<p align="center">
  <b>A desktop synth and live rig for any MIDI controller, your computer keyboard or your phone.</b><br>
  Hundreds of FM-1 community firmwares, a DX7, neural amp models, a pedalboard,<br>
  and an assistant that can work every part of it, from a chat or from Claude, ChatGPT or any MCP client.
</p>

<p align="center">
  <a href="#install">Install</a> ·
  <a href="#whats-inside">What's inside</a> ·
  <a href="#assistant">Assistant</a> ·
  <a href="#controllers-and-controls">Controllers</a> ·
  <a href="#build-from-source">Build</a> ·
  <a href="#credits">Credits</a>
</p>

![SynthForge in Community mode: the Felucca firmware, its screen, a NAM amp and the pedalboard](docs/screenshots/community.png)

### You don't need a studio to start

No vintage Yamaha, no effects pedals, no amps or cabs, not even a MIDI controller. SynthForge brings the DX7, the
pedalboard, the amp and the cab, and you can play it from **your computer's keyboard** or **your phone**. You don't
need to understand the technical side either: ask the **✦ Assistant** in plain words ("make it sound like an
80s ballad", "what chords go with A minor?", "give me a crunchy guitar amp") and it sets everything up for you,
explains what it did, and plays it back.

When you do have gear, it all fits: plug in a keyboard, pads and a foot controller (all at once if you like), pick
a firmware or a DX7 patch, run it through a real amp model and a board of pedals, and take it on stage in
full-screen Live mode. Everything works offline, and a **SynthForge** recording device carries the sound into
Audacity, a DAW or OBS.

## What's inside

| | |
|---|---|
| 🎛️ **Community mode** | The community firmwares for the M-VAVE FM-1 from [The Firmware Hub](https://thefirmwarehub.com/), unmodified, in an emulator. Your controller drives the firmware's buttons, encoders and keys, and its screen shows on the side. |
| 🎹 **DX7 mode** | A 6-operator FM synth in the style of the Yamaha DX7, with a full voice editor. Loads 32-voice `.syx` banks and names the chord you're holding. |
| 🔊 **Amp and cab** | A [NAM](https://www.neuralampmodeler.com/) amp model with Drive, then an impulse response (cab or room) with Mix, then master volume (0–150 %). Load your own `.nam` and `.wav` files, or browse TONE3000's library in the app. |
| 🧩 **Pedalboard** | 19 stompboxes (compressor, overdrive, fuzz, wah, chorus, phaser, delays, reverbs, EQ, pitch shift and more) before the amp or after the cab. Drag to reorder; save boards. |
| ⌨️ **Computer keyboard** | No MIDI controller? Play from the letters: A W S E D… are the piano keys, Z / X change octave, C / V play softer or harder. |
| 📱 **Phone as a controller** | Scan a QR code and your phone becomes a multi-touch keyboard with pads, pitch bend, mod and sustain, over Wi-Fi with no app to install. |
| 🎸 **Aux input** | A guitar, bass, microphone or any instrument on your audio interface gets its own amp, cab and pedals, alongside the synth or instead of it. |
| 🎤 **Voice cleanup** | Noise suppression, echo cancellation, filtering, a gate and compression for microphones, on automatically when the input looks like a mic or headset. |
| ⏱️ **Metronome** | 30–300 BPM, beats per bar, accented downbeat and its own volume. You hear it; recordings don't. |
| 🟣 **Live mode** | Full screen with big song tiles, previous / next, master volume and on/off for the amp, cab, aux input and every pedal. |
| ✦ **Assistant** | A chat that knows the whole app and music theory, plays the keyboard, finds tones on TONE3000 and firmwares in the catalog. Runs on a local Ollama model or Claude, ChatGPT, Gemini or any OpenAI-compatible server, and is reachable over MCP. |
| 📴 **Works offline** | Firmwares are kept as they download, and **Make available offline** fetches the whole catalog ahead of a gig. |
| ⏺️ **Record it anywhere** | The installer adds a recording device called **SynthForge** (VB-Audio's VB-CABLE). Pick it as the input in Audacity, a DAW or OBS while you keep hearing it on your speakers. |

### Two engines

**Community mode** runs real FM-1 firmware code, not imitations of it. The FM-1's screen draws its own menus and
pages beside the controls, and the **Now playing** card names the firmware, its author, licence and source.
SynthForge listens to how many notes a firmware plays and shows **MONO** or **POLY**.

**DX7 mode** opens every operator: level, ratio, detune, the four rates and levels of each envelope, velocity and
pan, plus algorithm, feedback, LFO and reverb. Hold some keys and the chord name appears above the keyboard.

![DX7 mode: the E.PIANO 1 voice in the editor, with Cmaj9 held on the keyboard](docs/screenshots/dx7.png)

### The sound chain

After the synth comes a guitar rig. The pedals before the amp (compression, drive) shape what the amp model hears.
The ones after the cab (modulation, delays, reverbs) shape the space. Every knob is draggable, and you can
right-click any knob or footswitch to play it from your controller.

![The pedalboard: compressor and overdrive, a NAM amp head, then chorus, ping-pong delay and hall reverb](docs/screenshots/pedalboard.png)

- **Amp:** a NAM model with Drive. **Cab or room:** an IR with Mix. **Master:** 0 to 150 %.
- **Aux input:** **AUX IN** in the sound bar sends an instrument on your audio interface through its own amp, cab
  and pedals. The synth keeps playing through its chain at the same time, or switch **SYNTH** off to use
  SynthForge as a guitar rig. **SYNTH / AUX IN** at the left of the sound bar picks which chain you edit.
- **Microphone voice cleanup:** select a microphone in **Amp & cab → AUX IN** and turn the input on.
  **Voice cleanup: Auto** recognizes microphone and headset names and enables noise suppression, echo cancellation,
  rumble and hiss filtering, a gentle noise gate, compression and peak control before the aux pedals. Choose **On**
  for a microphone connected through an audio interface, or **Off** for the original signal. Instrument inputs
  stay unprocessed in Auto. Cleanup settings are saved with performance presets.
- **Metronome:** on/off and **30–300 BPM** in the header, with beats per bar and a separate click volume under **▾**.
  It follows **Hear on** and is left out of **Send to**, including the virtual recording device. It keeps running
  through engine and preset changes. Tempo, meter and click volume are remembered; playback starts off when the app
  opens.

### On stage

Save whole sounds (engine, edited DX7 operators, both effects chains and controller mappings), then press **LIVE**.
Arrow keys, Page Up/Down and Space switch songs too, a foot controller can step through them, and Esc leaves.

![Live mode: five songs as big tiles, with the amp, cab, aux input, metronome and pedals as on/off buttons](docs/screenshots/live.png)

## Install

Run `SynthForge-setup-<version>.exe`, built with `npm run dist` (see [Build from source](#build-from-source)).
Setup installs the app and VB-CABLE. Windows asks for admin once, and VB-Audio recommends restarting after the
driver installs. If you skipped VB-CABLE, SynthForge shows **Install recording device** in **Setup**.

Then plug in a controller and play. Out of the box, the controls follow an Akai MPK Mini's factory layout, and
any controller can be mapped in a few clicks ([Controllers and controls](#controllers-and-controls)).

## TONE3000 library

**Browse** in the sound bar opens TONE3000's own picker. You sign in, pick a tone, and SynthForge downloads it.

- **Credits shown:** each tone shows its creator, licence and artwork.
- **Key needed:** browsing needs a TONE3000 API **publishable key**. Enter it under **🔑 TONE3000 key** in
  **Setup**. To create one, sign in at <https://www.tone3000.com/settings>. If it asks for a redirect URI, give it
  `http://127.0.0.1:47831/tone3000/callback`.
- **Never the secret key:** the secret key (`t3k_cs_…`) must never go into the app, and SynthForge refuses it.

## Assistant

**✦ Assistant** in the header opens a chat beside the instrument. Ask what anything is, or tell it what to do.
Every action it takes shows as a chip in the conversation, and a failed step shows in red with the reason, so you
can see exactly what it changed.

![The Assistant adding a chorus and a reverb after the cab, then explaining the FM-1 screen](docs/screenshots/assistant.png)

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

**Which model drives it:** the model button at the top of the panel picks one.

- **Ollama, on this computer:** free and private. If Ollama is installed, SynthForge lists your tool-capable models
  and recommends a Qwen model for your graphics card, from `qwen3.5:0.8b` up to `qwen3.8:27b`. It downloads that
  model with one click. SynthForge never installs Ollama itself: get it from <https://ollama.com/download>.
- **Claude, ChatGPT or Gemini:** paste an API key. Keys stay in the app's main process, encrypted with the system
  keychain, and never reach the page.
- **Any OpenAI-compatible server:** LM Studio, llama.cpp, vLLM and the like. Give its base URL.

**From other apps (MCP):** Claude Desktop, Claude Code or any MCP client can drive SynthForge with the same tools
while the app is running. In the model settings, open **Use from Claude Desktop, Claude Code or any MCP client**.
Then either **Copy MCP config (JSON)** into the client's MCP settings, or run the copied **Claude Code command**.
The server is `mcp/synthforge-mcp.cjs`. It reaches the running app over a local connection that needs a
per-install token, and web pages can't use it. Each call an MCP client makes shows in the chat as a dashed chip.

## No MIDI controller? Use your keyboard or your phone

**Computer keyboard:** the letters play the keys, laid out like a piano. The on-screen keys show which letter
plays them.

| Keys | Plays |
|---|---|
| `A S D F G H J K L ;` | the white keys, from C (C4 to start) |
| `W E` · `T Y U` · `O P` | the black keys in between |
| `Z` / `X` | an octave down / up (the **⌨** button left of the keys shows where you are) |
| `C` / `V` | softer / harder |

It goes by key position, so AZERTY and QWERTZ keyboards get the same layout. It never plays while you type in a
text box, and the **⌨** button turns it off.

**Your phone:** click **Phone** in the header and tick **Let a phone on this Wi-Fi play SynthForge**. With the
phone on the **same Wi-Fi** as the computer, scan the QR code with its camera. The page that opens is a controller:

- **Keys:** play with several fingers at once, and slide between keys. Lower on a key plays louder, and − / +
  change the octave. Turn the phone sideways for more keys.
- **Pads:** 16 of them (notes 36–51 on channel 10, like an MPK Mini's pads).
- **Strips and sustain:** a **bend** strip that springs back, a **mod** strip, and a **SUS** toggle.

Notes travel over a WebSocket on your local network, one tiny message per touch, so they arrive as you play
(about 1–2 ms from a tap to the app in our test). The phone shows up as its own controller, so its keys and pads
can be bound to anything under **Controls**. Several phones can play at once.

- **The link is secret:** anyone with it can play while the switch is on. **New link** disconnects every phone that
  has the old one, and switching it off closes the connection.
- **Windows firewall:** the first time, Windows may ask whether SynthForge can use the network. Allow it on
  **private networks**, or phones can't connect. Guest Wi-Fi networks often keep devices apart, which blocks
  phones too.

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
- `npm run test:ui` builds DX7 and FX and checks edited-voice recall, stable sliders, controls, shared notes, the
  small-window layout, saved-sound navigation, live mode, a fake aux input and offline worker activation. It uses an
  isolated profile and exits with a failure status when an assertion fails or a renderer reports an error. It also
  measures the metronome's monitor and recording signals separately and checks microphone cleanup, its bypass, and
  voice filtering using rendered audio samples.
- `npx electron scripts/agent-check.cjs [ollama-model]` tests every assistant tool, the MCP bridge and the panel.
  Given an Ollama model name, it also runs a real chat turn with that model.
- `npx electron scripts/phone-check.cjs` plays from the computer keyboard and from the phone page over its
  WebSocket. It times the notes, and checks that a vanished phone lets go of its notes, that wrong links get
  nothing, and that **New link** and **Off** cut phones off.
- `npx electron scripts/smoke.cjs [fm1]` drives the app.
- `scripts/fx-check.cjs <model.nam> <ir.wav>` measures the amp/cab/master chain, and `scripts/pedal-check.cjs` the
  pedalboard.
- `scripts/key-check.cjs` checks the TONE3000 key field, and `scripts/t3k-check.cjs` checks its sign-in callback.

**Screenshots:** `npx electron scripts/screenshots.cjs [ollama-model] [--nam=<model.nam>]` retakes the images in
`docs/screenshots/` in an isolated profile, so no personal devices, library or presets appear. With an Ollama model,
the Assistant shot is a real conversation; with a `.nam` file, the pedalboard shows the amp head.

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
  models. Each tone belongs to its creator under the licence shown with it. The amp in the screenshots is
  "Tim R Fender TwinVerb Norm Bright" from TONE3000.
- **[Neural Amp Modeler](https://github.com/sdatkinson/NeuralAmpModelerCore)** by Steven Atkinson (MIT): the NAM
  format and core.
- **[Tone.js](https://tonejs.github.io)** by Yotam Mann and contributors (MIT): the pedalboard's effects.
- **[VB-CABLE](https://vb-audio.com/Cable/)** by VB-Audio Software (Vincent Burel): the virtual audio cable behind the
  "SynthForge" recording device. It's donationware, so please
  [support VB-Audio](https://vb-audio.com/Cable/) if it's useful to you.

M-VAVE, FM-1, Akai and MPK Mini are trademarks of their respective owners. SynthForge isn't affiliated with any of
them.
