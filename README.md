# fwsynth

A desktop synth played from an Akai MPK Mini. It has two modes:

- **FM-1 firmware**: runs real M-VAVE FM-1 firmwares (the ones on [The Firmware Hub](https://thefirmwarehub.com/)) in
  [fm1-emu](https://github.com/joakimeriksson/fm1-emu) by Joakim Eriksson (MIT). fm1-emu emulates the FM-1's JieLi CPU and
  runs the unmodified `.fwsc` packages. Pick one from its library, or open or drop your own `.fwsc` file.
- **DX7**: the engine from [dx7-synth-js](https://github.com/mmontag/dx7-synth-js) by Matt Montag (MIT), with its own page.
  It shows six operators and the voice settings, and loads 32-voice `.syx` banks.

## The MPK Mini map

Knobs and pads are mapped per mode. Change any of them from the drawing at the bottom of the window.

| MPK | FM-1 mode | DX7 mode |
|---|---|---|
| Keys, joystick, sustain | MIDI in to the firmware (or "Panel keys" to play the FM-1's own keys) | MIDI in |
| K1–K4 | KNOB1–KNOB4 (encoders) | level, coarse, fine and detune of the operator being edited |
| K5 / K6 / K7 | SELECT / ALGORITHM / PRESETS | attack / release / feedback |
| K8 | MASTER | algorithm |
| Pads A1–A8 | ENV LFO FX SCL EDIT GLO ARP SEQ | edit OP1–OP6, preset − / + |
| Pads B1–B8 | OCT− OCT+ HOME SAVE PLAY REC SELECT− SELECT+ | mute OP1–OP6, notes off, revert |

The MPK's knobs have end stops and the FM-1's encoders don't. So when a knob turns, its movement becomes encoder
clicks ("Knob step" sets how many CC steps make one click).

The default MIDI numbers are the mk II's factory program 1. In that program knob 1 and the joystick's up axis both send
CC 1. If you use a different program, or want to separate them, click **Learn controls**, click a knob or pad in the
drawing, and move it on the MPK.

Firmwares listen on different MIDI channels: M-VAVE's stock firmware listens on 2, and Felucca's parts on 1–4. Set **Ch**
in the header to the one you need.

Only fwsynth should have the MPK open. On Windows a MIDI input can be used by one program at a time.

## Run

```
npm install
npm run build:dx7
rustup toolchain install stable-x86_64-pc-windows-gnu --profile minimal --target wasm32-unknown-unknown
npm run build:fm1     # builds vendor/fm1-emu to WebAssembly and copies it to app/fm1 with the bridge
npm start
```

`vendor/` holds the two upstream projects:

```
git clone --depth 1 https://github.com/joakimeriksson/fm1-emu vendor/fm1-emu
git clone --depth 1 https://github.com/mmontag/dx7-synth-js vendor/dx7-synth-js
```

Tests: `npm test` covers the mapping layer. `npx electron scripts/smoke.cjs` starts the app without a window, drives
the DX7 mode and saves `smoke.png`.

Firmwares belong to their authors and keep their own licences. M-VAVE's stock firmware is bring-your-own.
