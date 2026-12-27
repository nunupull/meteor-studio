<div align="center">
  <img src="public/icon.svg" width="72" height="72" alt="">
  <h1>Meteor Studio</h1>
  <p>Parametric EQ workbench, loudness-matched A/B &amp; ABX blind-test studio, ear-canal resonance sweep generator, and verified Equalizer APO bridge built specifically for the <strong>Moondrop Meteor</strong> (1DD + 2BA + 4 micro-planar) and <strong>Moonriver 2:TI</strong> (dual CS43198), powered by Electron and Web Audio <code>AudioWorklet</code>.</p>
  <p><a href="./README.md">简体中文</a> · <a href="https://nunupull.github.io/meteor-studio/">Launch Web Audio Studio</a> · <a href="https://github.com/nunupull/meteor-studio/releases">GitHub Releases</a> · <a href="./llms.txt">llms.txt</a></p>
</div>

Meteor Studio is an open-source (MIT) audio engineering utility built with TypeScript, React, Electron, and a 32-stage double-precision Direct Form II Transposed (`DF2T`) Web Audio `AudioWorklet`. You can launch the full Web Audio EQ and loudness-matched blind-test workbench directly in your browser at [nunupull.github.io/meteor-studio](https://nunupull.github.io/meteor-studio/) with 5 bundled Creative Commons / public-domain reference tracks—no installation required.

<table>
  <tr>
    <th width="50%">PEQ Workbench · 711 Measurements, Target Curves &amp; Predicted Response</th>
    <th width="50%">Blind Test · Loudness-Matched Band-by-Band A/B Preference Comparison</th>
  </tr>
  <tr>
    <td><a href="docs/images/peq-frequency-compare.png"><img src="docs/images/peq-frequency-compare.png" alt="Meteor Studio parametric EQ workbench overlaying IEC 60318-4 711 measurements, AutoEq target curves, and predicted compensated response"></a></td>
    <td><a href="docs/images/ab-blind-test.png"><img src="docs/images/ab-blind-test.png" alt="Meteor Studio blind-test interface performing loudness-matched anonymous A/B preference evaluation across frequency bands"></a></td>
  </tr>
</table>

Screenshots above are captured from the running application.

## Why This Project Exists

Tuning multi-driver high-sensitivity IEMs on Windows normally splits across disconnected tools with three recurring traps:

1. **System-wide EQ lacks measurement reference and loudness-matched blind validation.** Equalizer APO with Peace applies global EQ, yet you cannot overlay the IEM's 711 frequency response and predicted compensation curve—and boosting any band by 1 to 2 dB often sounds "clearer" purely because of loudness bias rather than better tonal balance.
2. **Online graph databases cannot run local blind tests or locate your personal ear-canal resonance peak.** Standard IEC 60318-4 (711) coupler peaks above 6 kHz do not align with every listener's real ear canal; blindly importing community high-frequency notches can either leave harsh sibilance untouched or carve away healthy air.
3. **Preview software and system-wide Equalizer APO easily stack double EQ by mistake.** Forgetting to bypass one side after exporting filters applies double gain/cut and causes digital clipping.

Meteor Studio unifies **multi-source 711 curves + target overlay**, **automatic loudness-matched A/B, Elo, and ABX blind testing**, **capped ear-canal resonance sweeping**, and **verified mutually exclusive Equalizer APO handoff** inside one closed-loop tool.

### How It Compares

| Dimension | Equalizer APO + Peace | Web Graph Tools (Squiglink, etc.) | Built-in Media Player EQs | Meteor Studio |
| --- | --- | --- | --- | --- |
| 711 measurement & target overlay | No built-in FR overlay | Graphs & export only | Fixed graphic sliders, no FR curves | Built-in Super Review & Jaytiss 711 curves, 3-way driver crossover zones, Harman IE 2019 & AutoEq targets |
| Loudness-matched blind evaluation | Manual toggling vulnerable to volume bias | No local high-res playback or blind test | No automatic loudness matching | Band-by-band loudness-matched A/B preference test, multi-preset anonymous Elo tournament & ABX test |
| Personal ear-canal peak detection | Needs separate signal generator | Coupler peak differs from real human ear canal | Not supported | Built-in `-12 dBFS` hard-limited 4 kHz–11.5 kHz sine / 1/3-octave noise sweep that inserts narrow-Q notches directly |
| Global APO & double-EQ prevention | Global only | Manual `.txt` download and overwrite | Player-local only | One-click Equalizer APO read/write with verified route checks and automatic mutual bypass between internal audition and global APO |
| Metering & external playback monitor | No live meters | No local audio metering | Limited to pro DAWs | Dual VU (`0 VU = -14 dBFS`), 96-band peak-hold RTA, M/S Lissajous phase scope, real-time LUFS & Windows loopback monitor |

## Key Capabilities

- **Unified 32-stage double-precision DSP pipeline.** Supports up to 20 user PEQ bands plus macro shelf/tilt and ISO-226 equal-loudness filters (32 double-precision `DF2T` biquad stages total). The exact same effective filter expansion drives the FR plot, automatic headroom preamp (`-1.5 dB` ceiling), internal `AudioWorklet` audition, and Equalizer APO export—with explicit capacity warnings instead of silent `.slice()` truncation. Also includes BS2B crossfeed and optional even-harmonic warmth.
- **Loudness-matched A/B, Elo & ABX blind tests.** Automatically attenuates the louder branch before switching so your ears judge tonal balance fairly across sub-bass, mid-bass, vocals, treble extension, and crossfeed, then synthesizes a custom PEQ preset from your blind choices.
- **Safe ear-canal resonance sweep (`4 kHz – 11.5 kHz`).** Pure sine, 1/3-octave narrowband noise, and pink noise generators hard-capped at `-12 dBFS` with manual slider or slow auto-sweep to locate your exact personal ear-canal standing-wave peak and insert a matched narrow-Q notch.
- **Preset interoperability & verified Equalizer APO bridge.** Import/export Equalizer APO (`.txt`), Poweramp EQ (`.json`), Wavelet 127-band GraphicEQ, and Squiglink FR files (`.txt`). Switching to Global APO verifies APO installation, device attachment, and config write before bypassing internal DSP—falling back cleanly on any failure.
- **Real-time metering & hardware diagnostics.** VU meters, 96-band RTA, M/S vectorscope, LUFS loudness, crest factor, Windows loopback metering, shared-mode sample-rate/bit-depth inspection, SPL calculator, and CS43198 digital filter reference.

## Quick Start

### Try Immediately in Your Browser

Open **[nunupull.github.io/meteor-studio](https://nunupull.github.io/meteor-studio/)** to test the live Web Audio PEQ canvas, 5 built-in reference tracks, loudness-matched blind test, and ear-canal sweep directly in Chrome or Edge (system-wide Equalizer APO write requires the Windows Electron desktop app).

### Run the Windows Desktop App from Source

Requires Windows 10/11, Node.js 18+, and [Equalizer APO](https://sourceforge.net/projects/equalizerapo/) if you want system-wide EQ:

```powershell
git clone https://github.com/nunupull/meteor-studio.git
cd meteor-studio
npm install
npm run build
npm start
```

Verification commands:

```powershell
npm run typecheck
npm test
npm run verify:release
```

## FAQ

| Question / Symptom | Resolution |
| --- | --- |
| Why does my Equalizer APO sound different from the internal preview in other tools? | Many tools truncate high-band filters or compute preamp differently between preview and export. Meteor Studio shares one unified 32-stage filter builder across FR graph, preamp, `AudioWorklet`, and APO `.txt` export. |
| Why does boosting treble make music sound better right away? | Even a `1 dB` perceived loudness increase biases human listeners toward the louder option. Use the built-in loudness-matched A/B or ABX test to compare presets at equal loudness. |
| How do I avoid applying EQ twice when using Equalizer APO? | Meteor Studio enforces verified mutual bypass: global APO mode only bypasses internal Web Audio processing after confirming Equalizer APO is installed, active on the endpoint, and the new config wrote cleanly. |

## Data & Reference Track Attribution

- **Frequency response & target data:** Adapted from [jaakkopasanen/AutoEq](https://github.com/jaakkopasanen/AutoEq) (Super Review and Jaytiss IEC 60318-4 measurements for Moondrop Meteor).
- **Bundled reference tracks (`public/tracks/`):** Wikimedia Commons Creative Commons / public-domain recordings (*Soft Drink* by Nctrnm CC BY 4.0; *Like Music (Renaissance)* by Snowflake CC BY-SA 3.0; *Standard Jazz Bars* by Jason Shaw CC BY 3.0; Chopin *Nocturne Op. 9 No. 2* Musopen CC0 1.0; Vivaldi *Spring Mvt. 1* by John Harrison CC BY-SA 4.0).

## Related Local-First Open-Source Tools

Indexed alongside all sibling local-first MIT tools at [nunupull.github.io](https://nunupull.github.io/):

- [ContextFlow](https://github.com/nunupull/contextflow) — Document-aware bilingual web translation, formula preservation & local wordbook
- [SubFlow](https://github.com/nunupull/subflow) — Live tab ASR, semantic sentence merging & local media bilingual subtitles
- [Foreign Press PDF](https://github.com/nunupull/foreign-press-pdf) — Printable two-pass LaTeX bilingual reading handouts with page-aligned vocabulary
- [OrthoScan](https://github.com/nunupull/ortho-scan) — Zero-dependency physical-optics 3D desk crop, ARAP flatten, deshadow & spectral unmix to `~34 KB` searchable MRC PDF
- [Cure](https://github.com/nunupull/cure) — Local-first spatial whiteboard & continuous manuscript writer on `node:sqlite` & Yjs

## License

Source code is released under the [MIT License](LICENSE). Bundled measurements and reference tracks retain their respective upstream licenses.
