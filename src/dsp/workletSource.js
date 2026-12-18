// METEOR // TI — 64-bit IEEE-754 Double-Precision AudioWorklet DSP Processor
// Features:
//  - Dual-bank cascaded Direct Form II Transposed biquads (Float64 state)
//  - 12 ms equal-power crossfade on preset/parameter update & A/B/Bypass switch (zero clicks)
//  - BS2B-style crossfeed (low-pass feed + direct tonal-preserving high shelf)
//  - Ultra-clean subtle 2nd-order even-harmonic analog warmth (bit-transparent when 0)
//  - Safe built-in test signal generator (sine sweep / Paul Kellet pink noise / narrowband)
//  - Telemetry stream (~25 Hz): RMS, peak, stereo correlation, momentary K-weighted LUFS proxy

const MAX_STAGES = 32;

function makeBank() {
  return {
    count: 0,
    b0: new Float64Array(MAX_STAGES),
    b1: new Float64Array(MAX_STAGES),
    b2: new Float64Array(MAX_STAGES),
    a1: new Float64Array(MAX_STAGES),
    a2: new Float64Array(MAX_STAGES),
    z1L: new Float64Array(MAX_STAGES),
    z2L: new Float64Array(MAX_STAGES),
    z1R: new Float64Array(MAX_STAGES),
    z2R: new Float64Array(MAX_STAGES),
    preamp: 1.0,
    crossfeedEnabled: false,
    cfFeed: 0.0,
    cfDirect: 1.0,
    cfLp: [1, 0, 0, 0, 0],
    cfHs: [1, 0, 0, 0, 0],
    cfLpZ: new Float64Array(4),
    cfHsZ: new Float64Array(4),
    warmth: 0.0
  };
}

function resetBankState(bank) {
  bank.z1L.fill(0);
  bank.z2L.fill(0);
  bank.z1R.fill(0);
  bank.z2R.fill(0);
  bank.cfLpZ.fill(0);
  bank.cfHsZ.fill(0);
}

function calcLP(fc, q, sr) {
  const w0 = (2 * Math.PI * Math.min(fc, sr * 0.45)) / sr;
  const c = Math.cos(w0);
  const s = Math.sin(w0);
  const a = s / (2 * q);
  const a0 = 1 + a;
  return [(1 - c) / (2 * a0), (1 - c) / a0, (1 - c) / (2 * a0), (-2 * c) / a0, (1 - a) / a0];
}

function calcHS(fc, gainDb, q, sr) {
  const w0 = (2 * Math.PI * Math.min(fc, sr * 0.45)) / sr;
  const c = Math.cos(w0);
  const s = Math.sin(w0);
  const a = s / (2 * q);
  const A = Math.pow(10, gainDb / 40);
  const t = 2 * Math.sqrt(A) * a;
  const a0 = (A + 1) - (A - 1) * c + t;
  return [
    (A * ((A + 1) + (A - 1) * c + t)) / a0,
    (-2 * A * ((A - 1) + (A + 1) * c)) / a0,
    (A * ((A + 1) + (A - 1) * c - t)) / a0,
    (2 * ((A - 1) - (A + 1) * c)) / a0,
    ((A + 1) - (A - 1) * c - t) / a0
  ];
}

function calcBP(fc, q, sr) {
  const w0 = (2 * Math.PI * Math.min(fc, sr * 0.46)) / sr;
  const c = Math.cos(w0);
  const s = Math.sin(w0);
  const a = s / (2 * q);
  const a0 = 1 + a;
  return [a / a0, 0, -a / a0, (-2 * c) / a0, (1 - a) / a0];
}

function applyOne(x, co, z, idx) {
  const y = co[0] * x + z[idx];
  z[idx] = co[1] * x - co[3] * y + z[idx + 1];
  z[idx + 1] = co[2] * x - co[4] * y;
  return y;
}

class MeteorDspProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.bankCurr = makeBank();
    this.bankNext = makeBank();
    this.xfadeSamples = Math.max(128, Math.round(sampleRate * 0.014)); // 14 ms
    this.xfadePos = 0;
    this.xfading = false;

    this.masterGain = 0.85;
    this.masterGainTarget = 0.85;

    // DC blocker state for warmth asymmetry
    this.dcPrevInL = 0;
    this.dcPrevOutL = 0;
    this.dcPrevInR = 0;
    this.dcPrevOutR = 0;

    // Generator state
    this.genMode = 'off';
    this.genFreq = 1000;
    this.genFreqTarget = 1000;
    this.genGain = 0;
    this.genGainTarget = 0;
    this.genPhase = 0;
    this.pinkB = new Float64Array(7);
    this.bpCo = calcBP(7500, 4.3, sampleRate);
    this.bpZ = new Float64Array(4);

    // Telemetry accumulators
    this.telInterval = Math.max(512, Math.round(sampleRate / 28));
    this.telCount = 0;
    this.sumL2 = 0;
    this.sumR2 = 0;
    this.sumLR = 0;
    this.peakL = 0;
    this.peakR = 0;
    this.clipped = false;
    this.momentaryEma = 1e-8;

    // Simple K-weighting high-shelf for momentary LUFS estimate
    this.kwCo = calcHS(1681, 4.0, 0.71, sampleRate);
    this.kwZ = new Float64Array(4);

    this.port.onmessage = (ev) => this.handleMessage(ev.data);
  }

  handleMessage(msg) {
    if (!msg) return;
    if (msg.type === 'config') {
      const b = this.xfading ? makeBank() : this.bankNext;
      resetBankState(b);
      const stages = Array.isArray(msg.stages) ? msg.stages.slice(0, MAX_STAGES) : [];
      b.count = stages.length;
      for (let i = 0; i < stages.length; i++) {
        b.b0[i] = stages[i].b0;
        b.b1[i] = stages[i].b1;
        b.b2[i] = stages[i].b2;
        b.a1[i] = stages[i].a1;
        b.a2[i] = stages[i].a2;
      }
      b.preamp = typeof msg.preamp === 'number' ? msg.preamp : 1.0;
      b.warmth = typeof msg.warmth === 'number' ? Math.max(0, Math.min(1, msg.warmth)) : 0;

      const cf = msg.crossfeed || 'off';
      if (cf === 'off') {
        b.crossfeedEnabled = false;
      } else {
        b.crossfeedEnabled = true;
        const fcut = cf === 'meier' ? 650 : cf === 'subtle' ? 720 : 700;
        b.cfFeed = cf === 'cmoy' ? 0.42 : cf === 'meier' ? 0.30 : 0.18;
        b.cfDirect = 1.0 / (1.0 + b.cfFeed * 0.55);
        const shelfGain = cf === 'cmoy' ? 3.0 : cf === 'meier' ? 2.1 : 1.3;
        b.cfLp = calcLP(fcut, 0.71, sampleRate);
        b.cfHs = calcHS(fcut * 1.1, shelfGain, 0.71, sampleRate);
      }

      if (this.xfading) {
        this.bankCurr = this.bankNext;
      }
      this.bankNext = b;
      this.xfadePos = 0;
      this.xfading = true;
    } else if (msg.type === 'master') {
      this.masterGainTarget = Math.max(0, Math.min(1.5, msg.gain));
    } else if (msg.type === 'generator') {
      this.genMode = msg.mode || 'off';
      this.genFreqTarget = Math.max(20, Math.min(19000, msg.freq || 1000));
      // Hard safety ceiling: -12 dBFS max for test generator
      const rawGain = this.genMode === 'off' ? 0 : Math.pow(10, Math.min(-12, msg.gainDb ?? -28) / 20);
      this.genGainTarget = rawGain;
      this.bpCo = calcBP(this.genFreqTarget, 4.3, sampleRate);
    }
  }

  runBank(bank, inL, inR) {
    let l = inL * bank.preamp;
    let r = inR * bank.preamp;
    for (let s = 0; s < bank.count; s++) {
      const b0 = bank.b0[s];
      const b1 = bank.b1[s];
      const b2 = bank.b2[s];
      const a1 = bank.a1[s];
      const a2 = bank.a2[s];

      const yL = b0 * l + bank.z1L[s];
      bank.z1L[s] = b1 * l - a1 * yL + bank.z2L[s];
      bank.z2L[s] = b2 * l - a2 * yL;
      l = yL;

      const yR = b0 * r + bank.z1R[s];
      bank.z1R[s] = b1 * r - a1 * yR + bank.z2R[s];
      bank.z2R[s] = b2 * r - a2 * yR;
      r = yR;
    }

    if (bank.crossfeedEnabled) {
      const lpL = applyOne(l, bank.cfLp, bank.cfLpZ, 0);
      const lpR = applyOne(r, bank.cfLp, bank.cfLpZ, 2);
      const hsL = applyOne(l, bank.cfHs, bank.cfHsZ, 0);
      const hsR = applyOne(r, bank.cfHs, bank.cfHsZ, 2);
      l = bank.cfDirect * hsL + bank.cfFeed * lpR;
      r = bank.cfDirect * hsR + bank.cfFeed * lpL;
    }

    return [l, r];
  }

  nextPink() {
    const white = Math.random() * 2 - 1;
    const b = this.pinkB;
    b[0] = 0.99886 * b[0] + white * 0.0555179;
    b[1] = 0.99332 * b[1] + white * 0.0750759;
    b[2] = 0.96900 * b[2] + white * 0.1538520;
    b[3] = 0.86650 * b[3] + white * 0.3104856;
    b[4] = 0.55000 * b[4] + white * 0.5329522;
    b[5] = -0.7616 * b[5] - white * 0.0168980;
    const out = (b[0] + b[1] + b[2] + b[3] + b[4] + b[5] + b[6] + white * 0.5362) * 0.11;
    b[6] = white * 0.115926;
    return out;
  }

  process(inputs, outputs) {
    const output = outputs[0];
    if (!output || output.length === 0) return true;
    const outL = output[0];
    const outR = output[1] || output[0];
    const input = inputs[0];
    const inL = input && input[0] ? input[0] : null;
    const inR = input && input[1] ? input[1] : inL;
    const n = outL.length;

    const gainSlew = 0.004;
    const freqSlew = 0.008;
    const dcR = 0.9975;

    for (let i = 0; i < n; i++) {
      this.masterGain += (this.masterGainTarget - this.masterGain) * gainSlew;
      this.genGain += (this.genGainTarget - this.genGain) * 0.003;
      this.genFreq += (this.genFreqTarget - this.genFreq) * freqSlew;

      let xL = inL ? inL[i] : 0;
      let xR = inR ? inR[i] : 0;

      if (this.genGain > 1e-6) {
        let g = 0;
        if (this.genMode === 'sine') {
          g = Math.sin(this.genPhase);
          this.genPhase += (2 * Math.PI * this.genFreq) / sampleRate;
          if (this.genPhase > 2 * Math.PI) this.genPhase -= 2 * Math.PI;
        } else if (this.genMode === 'pink') {
          g = this.nextPink();
        } else if (this.genMode === 'narrow') {
          g = applyOne(this.nextPink(), this.bpCo, this.bpZ, 0) * 2.8;
        }
        g *= this.genGain;
        xL += g;
        xR += g;
      }

      let yL, yR, warmth;
      if (this.xfading) {
        const [cL, cR] = this.runBank(this.bankCurr, xL, xR);
        const [nL, nR] = this.runBank(this.bankNext, xL, xR);
        const t = this.xfadePos / this.xfadeSamples;
        const wCurr = Math.cos(t * Math.PI * 0.5);
        const wNext = Math.sin(t * Math.PI * 0.5);
        yL = cL * wCurr + nL * wNext;
        yR = cR * wCurr + nR * wNext;
        warmth = this.bankCurr.warmth * (1 - t) + this.bankNext.warmth * t;
        this.xfadePos++;
        if (this.xfadePos >= this.xfadeSamples) {
          this.bankCurr = this.bankNext;
          this.bankNext = makeBank();
          this.xfading = false;
        }
      } else {
        const [cL, cR] = this.runBank(this.bankCurr, xL, xR);
        yL = cL;
        yR = cR;
        warmth = this.bankCurr.warmth;
      }

      // Gentle 2nd-order even-harmonic analog warmth (skipped cleanly at 0)
      if (warmth > 0.002) {
        const k = warmth * 0.14;
        const sL = yL + k * (yL * yL) - 0.16 * k * (yL * yL * yL);
        const sR = yR + k * (yR * yR) - 0.16 * k * (yR * yR * yR);
        const dL = sL - this.dcPrevInL + dcR * this.dcPrevOutL;
        this.dcPrevInL = sL;
        this.dcPrevOutL = dL;
        const dR = sR - this.dcPrevInR + dcR * this.dcPrevOutR;
        this.dcPrevInR = sR;
        this.dcPrevOutR = dR;
        yL = dL;
        yR = dR;
      }

      // Pre-fader telemetry (post-DSP, reflects exact EQ + Preamp headroom)
      const absL = Math.abs(yL);
      const absR = Math.abs(yR);
      if (absL > this.peakL) this.peakL = absL;
      if (absR > this.peakR) this.peakR = absR;
      if (absL >= 0.995 || absR >= 0.995) this.clipped = true;
      this.sumL2 += yL * yL;
      this.sumR2 += yR * yR;
      this.sumLR += yL * yR;

      const kwL = applyOne(yL, this.kwCo, this.kwZ, 0);
      const kwR = applyOne(yR, this.kwCo, this.kwZ, 2);
      this.momentaryEma = this.momentaryEma * 0.99994 + 0.00006 * (0.5 * (kwL * kwL + kwR * kwR));

      // Apply master app fader + emergency soft safety clamp above 0.985
      let fL = yL * this.masterGain;
      let fR = yR * this.masterGain;
      if (Math.abs(fL) > 0.985) fL = Math.tanh(fL);
      if (Math.abs(fR) > 0.985) fR = Math.tanh(fR);

      outL[i] = fL;
      outR[i] = fR;

      this.telCount++;
      if (this.telCount >= this.telInterval) {
        const rmsL = Math.sqrt(this.sumL2 / this.telCount);
        const rmsR = Math.sqrt(this.sumR2 / this.telCount);
        const denom = Math.sqrt(this.sumL2 * this.sumR2);
        const corr = denom > 1e-12 ? Math.max(-1, Math.min(1, this.sumLR / denom)) : 1;
        this.port.postMessage({
          rmsL,
          rmsR,
          peakL: this.peakL,
          peakR: this.peakR,
          corr,
          clipped: this.clipped,
          momentaryLufs: -0.691 + 10 * Math.log10(Math.max(1e-9, this.momentaryEma * 2))
        });
        this.telCount = 0;
        this.sumL2 = 0;
        this.sumR2 = 0;
        this.sumLR = 0;
        this.peakL = 0;
        this.peakR = 0;
        this.clipped = false;
      }
    }
    return true;
  }
}

registerProcessor('meteor-dsp-processor', MeteorDspProcessor);
