# SynthFoundry

A desktop synth for the **Akai MPK Mini**. The app is called **fwsynth**. Plug in the MPK, open fwsynth, and play:

- **Community mode:** runs the community firmwares for the M-VAVE FM-1 from
  [The Firmware Hub](https://thefirmwarehub.com/), unmodified, in an emulator. The MPK becomes the FM-1: its keys,
  knobs and pads drive the firmware, and the firmware's screen and LEDs show on the side.
- **DX7 mode:** a 6-operator FM synth in the style of the Yamaha DX7. It loads 32-voice `.syx` banks and shows the
  chords you could make from the keys you're holding.
- **Amp and cab:** after the synth comes a sound bar:
  - **Master volume:** 0 to 150 %.
  - **Amp:** a [NAM](https://www.neuralampmodeler.com/) amp model, with Drive.
  - **Cab or room:** an impulse response (IR), with Mix.
  - **Where they come from:** load your own `.nam` and `.wav` files, or browse TONE3000's library in the app.
- **Pedalboard:** 19 stompboxes (compressor, overdrive, fuzz, wah, chorus, phaser, delays, reverbs, EQ, pitch shift
  and more) before the amp or after the cab. Drag them to reorder, save boards, and right-click any knob or footswitch
  to play it from an MPK knob or pad.
- **Record it anywhere:** the installer adds a recording device called **fwsynth**, using VB-Audio's VB-CABLE. Pick
  "fwsynth" as the input in Audacity, a DAW or OBS while you keep hearing it on your speakers ("Hear on").

## Install

Run `fwsynth-setup-<version>.exe`, built with `npm run dist` (see below). Setup installs the app and VB-CABLE.
Windows asks for admin once, and VB-Audio recommends restarting after the driver installs. If you skipped VB-CABLE,
fwsynth shows **Install recording device** in its header.

## TONE3000 library

**Browse** in the sound bar opens TONE3000's own picker. You sign in, pick a tone, and fwsynth downloads it.
- **Credits shown:** each tone shows its creator, licence and artwork.
- **Key needed:** browsing needs a TONE3000 API **publishable key**. Enter it under **🔑 TONE3000 key** in the sound
  bar. To create one, sign in at <https://www.tone3000.com/settings>. If it asks for a redirect URI, give it
  `http://127.0.0.1:47831/tone3000/callback`.
- **Never the secret key:** the secret key (`t3k_cs_…`) must never go into the app, and fwsynth refuses it.

## The MPK Mini map

Knobs and pads are mapped per mode. Change any of them with **Edit map**, or with **Learn**: click a control on the
drawing, then move it on the MPK.

| MPK | Community mode | DX7 mode |
|---|---|---|
| Keys, joystick, sustain | MIDI in to the firmware (or "Panel keys" to play the FM-1's own keys) | MIDI in |
| K1–K4 | KNOB1–KNOB4 (encoders) | level, coarse, fine and detune of the operator being edited |
| K5 / K6 / K7 | SELECT / ALGORITHM / PRESETS | attack / release / feedback |
| K8 | MASTER | algorithm |
| Pads A1–A8 | ENV LFO FX SCL EDIT GLO ARP SEQ | edit OP1–OP6, preset − / + |
| Pads B1–B8 | OCT− OCT+ HOME SAVE PLAY REC SELECT− SELECT+ | mute OP1–OP6, notes off, revert |

The MPK's knobs stop at each end and the FM-1's encoders don't, so turning a knob becomes encoder clicks. **Knob step**
sets how many MIDI steps make one click.

**Firmware-specific settings:**
- **MIDI channel:** firmwares listen on different channels. fwsynth remembers **Ch** per firmware and starts X0X on 2.
  If a key makes no sound, the app says so.
- **Mono or poly:** some firmwares play one note at a time. fwsynth listens and shows **MONO** or **POLY**, and the
  **Mono** button sets it yourself. Holding more keys than a mono firmware can play turns them red.

Only fwsynth should have the MPK open: on Windows, one program at a time can use a MIDI input. Launching fwsynth a
second time closes the first window.

## Build from source

Windows, Node 20+, Rust (for the emulator):

```
git clone --depth 1 https://github.com/joakimeriksson/fm1-emu vendor/fm1-emu
git clone --depth 1 https://github.com/mmontag/dx7-synth-js vendor/dx7-synth-js
npm install                # also builds the sound chain (app/fx)
npm run build:dx7
rustup toolchain install stable-x86_64-pc-windows-gnu --profile minimal --target wasm32-unknown-unknown
npm run build:fm1          # fm1-emu -> WebAssembly -> app/fm1, with fwsynth's bridge
npm start
```

**Installer:** unzip VB-Audio's `VBCABLE_Driver_Pack*.zip` (from <https://vb-audio.com/Cable/>), unchanged, into
`installer/vbcable/`, then run `npm run dist`. That writes `dist/fwsynth-setup-<version>.exe`.

**Tests:**
- `npm test` covers the mapping, chords and voice counting.
- `npx electron scripts/smoke.cjs [fm1]` drives the app.
- `scripts/fx-check.cjs <model.nam> <ir.wav>` measures the amp/cab/master chain, and `scripts/pedal-check.cjs` the pedalboard.
- `scripts/key-check.cjs` checks the TONE3000 key field, and `scripts/t3k-check.cjs` checks its sign-in callback.

## Credits

SynthFoundry stands on other people's work. Thank you:

- **[The Firmware Hub](https://thefirmwarehub.com/)**, run by **Sven Trogus** ([zvenson](https://github.com/zvenson),
  Designburg). It collects, mirrors and installs the FM-1 community firmwares that Community mode plays, and it's
  free. If it gave you something, [buy him a coffee](https://paypal.me/zvenson).
- **The firmware authors:** every firmware belongs to its authors under its own licence. fwsynth shows the author,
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
  "fwsynth" recording device. It's donationware, so please
  [support VB-Audio](https://vb-audio.com/Cable/) if it's useful to you.

M-VAVE, FM-1, Akai and MPK Mini are trademarks of their respective owners. SynthFoundry isn't affiliated with any of
them.
