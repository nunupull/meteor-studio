import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

import { createFlatChain } from '../src/data/presets';
import { MeteorAudioEngine } from '../src/dsp/audioEngine';
import {
  MAX_USER_PEQ_BANDS,
  MAX_WORKLET_STAGES,
  buildEffectiveBands,
  buildWorkletConfigPayload,
  calcBiquad,
  computeBandsResponseDb,
  computeEffectivePreampDb,
  dbToLinear,
  evalBiquadMagSq,
  formatEqualizerApo,
  parseParametricEq,
  tryAppendUserBand
} from '../src/dsp/biquad';
import { createAdaptiveFrameLoop } from '../src/dsp/frameScheduler';
import { attemptSwitchRouteMode, parseImportedFileText } from '../src/dsp/routeMode';
import type { BiquadCoeffs } from '../src/dsp/biquad';
import type { DspChain, EqBand, HardwareScan } from '../src/types/audio';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const workletSourcePath = path.resolve(__dirname, '../src/dsp/workletSource.js');

function instantiateWorkletProcessor(sr = 96000) {
  const code = fs.readFileSync(workletSourcePath, 'utf8');
  let RegisteredClass: (new () => any) | null = null;
  class StubAudioWorkletProcessor {
    port = {
      onmessage: null as ((ev: { data: unknown }) => void) | null,
      postMessage: () => {}
    };
  }
  const sandbox = {
    sampleRate: sr,
    AudioWorkletProcessor: StubAudioWorkletProcessor,
    Float64Array,
    Math,
    Array,
    Boolean,
    registerProcessor: (_name: string, cls: new () => any) => {
      RegisteredClass = cls;
    }
  };
  vm.runInNewContext(code, sandbox, { filename: 'workletSource.js' });
  assert.ok(RegisteredClass, 'MeteorDspProcessor should register itself');
  return new (RegisteredClass as new () => any)();
}

function assertCoeffsClose(actual: BiquadCoeffs, expected: BiquadCoeffs, tol = 1e-12, label = '') {
  for (const key of ['b0', 'b1', 'b2', 'a1', 'a2'] as const) {
    assert.ok(
      Math.abs(actual[key] - expected[key]) <= tol,
      `${label} coeff ${key} mismatch: actual=${actual[key]} expected=${expected[key]}`
    );
  }
}

function make16BandAuditChain(): DspChain {
  const freqs = [28, 45, 70, 110, 175, 260, 420, 680, 1050, 1550, 2300, 3200, 4600, 6400, 8800, 12500];
  const gains = [1.2, -0.8, 1.5, -1.1, -1.4, 0.9, 0.6, -0.7, -1.3, 1.1, -0.9, 1.4, -1.2, 1.6, -1.0, 1.3];
  const bands: EqBand[] = freqs.map((freq, idx) => ({
    id: `p_${idx + 1}`,
    enabled: true,
    type: idx === 0 ? 'LSC' : idx === 15 ? 'HSC' : 'PK',
    freq,
    gain: gains[idx],
    q: +(0.75 + (idx % 5) * 0.35).toFixed(2),
    label: `Band ${idx + 1}`
  }));

  return {
    bands,
    preampDb: -3.0,
    autoPreamp: true,
    limiterGuard: true,
    crossfeed: 'off',
    warmth: 0,
    loudness: 100,
    subBassDb: 2,
    tiltDb: 1
  };
}

function makeScan(overrides: Partial<HardwareScan['apo']>): HardwareScan {
  return {
    scannedAt: '2026-12-18T00:00:00.000Z',
    score: 90,
    connected: true,
    device: {
      model: 'MOONDROP Moonriver2 Ti',
      vid: '2FC6',
      pid: 'F06B',
      driver: 'usbaudio2',
      isOfficialDriver: false,
      endpointName: 'Speakers (MOONDROP Moonriver2 Ti)',
      endpointGuid: '{00000000-0000-0000-0000-000000000001}',
      format: {
        formatTag: 65534,
        channels: 2,
        sampleRate: 96000,
        bitsPerSample: 32,
        validBitsPerSample: 32
      },
      sysFxDisabled: false
    },
    endpoints: [],
    apo: {
      installed: true,
      configDirExists: true,
      configDir: 'C:\\Program Files\\EqualizerAPO\\config',
      meteorConfigPath: 'C:\\Program Files\\EqualizerAPO\\config\\meteor-studio.txt',
      meteorFileExists: true,
      writable: true,
      included: true,
      hookedOnDevice: true,
      deviceSelectorPath: 'C:\\Program Files\\EqualizerAPO\\DeviceSelector.exe',
      endpointGuid: '{00000000-0000-0000-0000-000000000001}',
      ...overrides
    },
    checks: []
  };
}

test('Finding #9: 16 non-zero PEQ bands + sub-bass +2 dB + tilt +1 dB + loudness 100% @ 96 kHz / 72 SPL keeps all 21 stages identical across curve, preamp, AudioWorklet, and APO export', () => {
  const sampleRate = 96000;
  const listeningSpl = 72;
  const chain = make16BandAuditChain();

  // 1. Canonical effective bands must contain all 21 stages including the 9.5 kHz air loudness shelf.
  const effectiveBands = buildEffectiveBands(chain, listeningSpl);
  assert.equal(effectiveBands.length, 21);
  const lastStage = effectiveBands[20];
  assert.equal(lastStage.id, '__macro_loud_air');
  assert.equal(lastStage.type, 'HSC');
  assert.equal(lastStage.freq, 9500);
  assert.equal(lastStage.gain, 0.6);

  const canonicalCoeffs = effectiveBands.map((b) => calcBiquad(b.type, b.freq, b.gain, b.q, sampleRate));

  // 2. Worklet config payload & MeteorAudioEngine.applyChain must emit all 21 stages without 20-stage truncation.
  const expectedPreampDb = computeEffectivePreampDb(chain, sampleRate, listeningSpl);
  const payload = buildWorkletConfigPayload(chain, { sampleRate, listeningSpl });
  assert.equal(payload.stages.length, 21);
  assert.ok(Math.abs(payload.preamp - dbToLinear(expectedPreampDb)) <= 1e-12);

  const engine = new MeteorAudioEngine();
  const postedMessages: any[] = [];
  (engine as any).ctx = { sampleRate };
  (engine as any).workletNode = {
    port: {
      postMessage: (msg: unknown) => postedMessages.push(msg)
    }
  };
  engine.applyChain(chain, { bypassed: false, extraGainDb: 0, listeningSpl });
  assert.equal(postedMessages.length, 1);
  assert.equal(postedMessages[0].stages.length, 21);

  for (let i = 0; i < 21; i++) {
    assertCoeffsClose(postedMessages[0].stages[i], canonicalCoeffs[i], 1e-15, `engine stage ${i}`);
  }

  // 3. Real AudioWorklet processor (workletSource.js) must accept and load all 21 stages (no 0.30 dB drop at 9.5 kHz).
  const processor = instantiateWorkletProcessor(sampleRate);
  assert.ok(MAX_WORKLET_STAGES >= 32);
  processor.handleMessage(postedMessages[0]);
  assert.equal(processor.bankNext.count, 21);
  for (let i = 0; i < 21; i++) {
    const bankCoeffs: BiquadCoeffs = {
      b0: processor.bankNext.b0[i],
      b1: processor.bankNext.b1[i],
      b2: processor.bankNext.b2[i],
      a1: processor.bankNext.a1[i],
      a2: processor.bankNext.a2[i]
    };
    assertCoeffsClose(bankCoeffs, canonicalCoeffs[i], 1e-15, `worklet bank stage ${i}`);
  }

  // Verify frequency response at 9.5 kHz from worklet stages matches computeBandsResponseDb to machine precision.
  const testGrid = [60, 250, 1000, 4000, 9500, 16000];
  const curveDb = computeBandsResponseDb(effectiveBands, testGrid, sampleRate);
  const workletCurveDb = testGrid.map((f) => {
    const w = (2 * Math.PI * f) / sampleRate;
    let magSq = 1;
    for (let i = 0; i < processor.bankNext.count; i++) {
      magSq *= evalBiquadMagSq(
        {
          b0: processor.bankNext.b0[i],
          b1: processor.bankNext.b1[i],
          b2: processor.bankNext.b2[i],
          a1: processor.bankNext.a1[i],
          a2: processor.bankNext.a2[i]
        },
        w
      );
    }
    return 10 * Math.log10(Math.max(1e-12, magSq));
  });
  for (let i = 0; i < testGrid.length; i++) {
    assert.ok(
      Math.abs(workletCurveDb[i] - curveDb[i]) <= 1e-11,
      `FR mismatch at ${testGrid[i]} Hz: worklet=${workletCurveDb[i]} curve=${curveDb[i]}`
    );
  }

  // 4. Equalizer APO export must emit the exact same Preamp and all 21 stages with matching coefficients.
  const apoText = formatEqualizerApo(chain, { listeningSpl, sampleRate });
  const parsedApo = parseParametricEq(apoText);
  assert.equal(parsedApo.preampDb, +expectedPreampDb.toFixed(1));
  assert.equal(parsedApo.bands.length, 21);
  for (let i = 0; i < 21; i++) {
    const apoCoeffs = calcBiquad(
      parsedApo.bands[i].type,
      parsedApo.bands[i].freq,
      parsedApo.bands[i].gain,
      parsedApo.bands[i].q,
      sampleRate
    );
    assertCoeffsClose(apoCoeffs, canonicalCoeffs[i], 1e-12, `APO stage ${i}`);
  }
});

test('Finding #9: 20 user PEQ bands + all 5 macro stages (25 total) execute without truncation, while >20 user PEQ bands produce explicit UI/import validation warnings', () => {
  const chain = createFlatChain();
  chain.bands = Array.from({ length: MAX_USER_PEQ_BANDS }, (_, idx) => ({
    id: `u_${idx + 1}`,
    enabled: true,
    type: 'PK' as const,
    freq: 40 + idx * 450,
    gain: idx % 2 === 0 ? 1.5 : -1.2,
    q: 1.4
  }));
  chain.subBassDb = 2.5;
  chain.tiltDb = -1.5;
  chain.loudness = 100;

  const effective = buildEffectiveBands(chain, 72);
  assert.equal(effective.length, 25);
  const payload = buildWorkletConfigPayload(chain, { sampleRate: 96000, listeningSpl: 72 });
  assert.equal(payload.stages.length, 25);
  const processor = instantiateWorkletProcessor(96000);
  processor.handleMessage(payload);
  assert.equal(processor.bankNext.count, 25);

  // Attempting to add a 21st user PEQ band returns an explicit validation warning instead of silently dropping.
  const addRes = tryAppendUserBand(chain, {
    id: 'u_21',
    enabled: true,
    type: 'PK',
    freq: 9000,
    gain: -2.0,
    q: 4.0
  });
  assert.equal(addRes.ok, false);
  if (!addRes.ok) {
    assert.match(addRes.message, /20/);
    assert.equal(addRes.chain.bands.length, 20);
  }

  // Attempting to import a 21-band ParametricEQ.txt rejects with an explicit warning instead of silently truncating.
  const overLimitTxt = [
    'Preamp: -4.0 dB',
    ...Array.from({ length: 21 }, (_, idx) => `Filter ${idx + 1}: ON PK Fc ${100 + idx * 200} Hz Gain 1.5 dB Q 1.40`)
  ].join('\n');
  const txtImport = parseImportedFileText(overLimitTxt, 'OverLimit.txt', [20, 1000, 20000]);
  assert.equal(txtImport.ok, false);
  if (!txtImport.ok) {
    assert.equal(txtImport.reason, 'too-many-bands');
    assert.match(txtImport.toastMsg, /21/);
    assert.match(txtImport.toastMsg, /20/);
  }

  // Attempting to import a 22-band JSON preset rejects with an explicit warning.
  const overLimitJson = JSON.stringify({
    name: 'TooManyBands',
    chain: {
      ...chain,
      bands: Array.from({ length: 22 }, (_, i) => ({
        id: `j_${i}`,
        enabled: true,
        type: 'PK',
        freq: 100 + i * 100,
        gain: 1,
        q: 1
      }))
    }
  });
  const jsonImport = parseImportedFileText(overLimitJson, 'OverLimit.json', [20, 1000, 20000]);
  assert.equal(jsonImport.ok, false);
  if (!jsonImport.ok) {
    assert.equal(jsonImport.reason, 'too-many-bands');
    assert.match(jsonImport.toastMsg, /22/);
  }

  // Importing a valid 20-band ParametricEQ.txt succeeds without dropping any band.
  const valid20Txt = [
    'Preamp: -3.5 dB',
    ...Array.from({ length: 20 }, (_, idx) => `Filter ${idx + 1}: ON PK Fc ${100 + idx * 200} Hz Gain 1.2 dB Q 1.40`)
  ].join('\n');
  const okImport = parseImportedFileText(valid20Txt, 'Valid20.txt', [20, 1000, 20000]);
  assert.equal(okImport.ok, true);
  if (okImport.ok && okImport.kind === 'preset') {
    assert.equal(okImport.preset.chain.bands.length, 20);
  }
});

test('Finding #10: switching to system APO mode keeps internal DSP active and reports specific failure reason when APO is uninstalled, unbound, unmounted, or write fails', async () => {
  const chain = createFlatChain();

  // 1. Uninstalled APO -> must keep routeMode="internal", internalDspBypassed=false, never write or pause.
  let writeCount = 0;
  let paused = false;
  const uninstalledOutcome = await attemptSwitchRouteMode({
    targetMode: 'apo',
    currentScan: makeScan({ installed: false, hookedOnDevice: false, included: false }),
    chain,
    writeApoConfig: async () => {
      writeCount++;
      return { ok: true };
    },
    pauseInternalAudio: () => {
      paused = true;
    }
  });
  assert.equal(uninstalledOutcome.ok, false);
  assert.equal(uninstalledOutcome.routeMode, 'internal');
  assert.equal(uninstalledOutcome.internalDspBypassed, false);
  assert.equal(uninstalledOutcome.failureReason, 'uninstalled');
  assert.match(uninstalledOutcome.toastMsg, /未安装/);
  assert.equal(writeCount, 0);
  assert.equal(paused, false);

  // 2. Installed but device unbound -> must keep routeMode="internal", internalDspBypassed=false.
  const unboundOutcome = await attemptSwitchRouteMode({
    targetMode: 'apo',
    currentScan: makeScan({ installed: true, hookedOnDevice: false, included: true }),
    chain,
    writeApoConfig: async () => {
      writeCount++;
      return { ok: true };
    },
    pauseInternalAudio: () => {
      paused = true;
    }
  });
  assert.equal(unboundOutcome.ok, false);
  assert.equal(unboundOutcome.routeMode, 'internal');
  assert.equal(unboundOutcome.internalDspBypassed, false);
  assert.equal(unboundOutcome.failureReason, 'unbound-device');
  assert.match(unboundOutcome.toastMsg, /绑定/);
  assert.equal(writeCount, 0);
  assert.equal(paused, false);

  // 3. Installed & device hooked, but meteor-studio.txt not mounted (included=false) -> keep internal mode.
  const unmountedOutcome = await attemptSwitchRouteMode({
    targetMode: 'apo',
    currentScan: makeScan({ installed: true, hookedOnDevice: true, included: false }),
    chain,
    writeApoConfig: async () => {
      writeCount++;
      return { ok: true };
    },
    pauseInternalAudio: () => {
      paused = true;
    }
  });
  assert.equal(unmountedOutcome.ok, false);
  assert.equal(unmountedOutcome.routeMode, 'internal');
  assert.equal(unmountedOutcome.internalDspBypassed, false);
  assert.equal(unmountedOutcome.failureReason, 'unmounted-include');
  assert.match(unmountedOutcome.toastMsg, /挂载/);
  assert.equal(writeCount, 0);
  assert.equal(paused, false);

  // 4. Installed, bound, and mounted, but config write fails -> keep internal mode with internal DSP active.
  const writeFailedOutcome = await attemptSwitchRouteMode({
    targetMode: 'apo',
    currentScan: makeScan({ installed: true, hookedOnDevice: true, included: true }),
    chain,
    writeApoConfig: async () => {
      writeCount++;
      return { ok: false, message: '无写入权限：EACCES' };
    },
    pauseInternalAudio: () => {
      paused = true;
    }
  });
  assert.equal(writeCount, 1);
  assert.equal(writeFailedOutcome.ok, false);
  assert.equal(writeFailedOutcome.routeMode, 'internal');
  assert.equal(writeFailedOutcome.internalDspBypassed, false);
  assert.equal(writeFailedOutcome.failureReason, 'write-failed');
  assert.match(writeFailedOutcome.toastMsg, /EACCES/);
  assert.equal(paused, false);

  // 5. All checks pass and write succeeds -> commit routeMode="apo" and bypass internal DSP.
  let writtenContent = '';
  const readyOutcome = await attemptSwitchRouteMode({
    targetMode: 'apo',
    currentScan: makeScan({ installed: true, hookedOnDevice: true, included: true }),
    chain,
    devicePattern: 'MOONDROP Moonriver2 Ti',
    profileName: 'Audit Ready',
    writeApoConfig: async (content) => {
      writtenContent = content;
      return { ok: true };
    },
    pauseInternalAudio: () => {
      paused = true;
    }
  });
  assert.equal(readyOutcome.ok, true);
  assert.equal(readyOutcome.routeMode, 'apo');
  assert.equal(readyOutcome.internalDspBypassed, true);
  assert.equal(paused, true);
  assert.match(writtenContent, /Device: MOONDROP Moonriver2 Ti/);
});

test('Adaptive frame scheduler drops to 0 rAF when idle or hidden and wakes immediately on triggerDraw or visibility restore', () => {
  let hidden = false;
  let animating = true;
  let drawCount = 0;
  let visCb: (() => void) | null = null;
  const queuedFrames = new Map<number, () => void>();
  let nextId = 1;
  const intervals = new Map<number, () => void>();

  const loop = createAdaptiveFrameLoop({
    draw: () => {
      drawCount++;
      return animating;
    },
    shouldWake: () => animating,
    env: {
      isHidden: () => hidden,
      onVisibilityChange: (cb) => {
        visCb = cb;
        return () => {
          visCb = null;
        };
      },
      requestFrame: (cb) => {
        const id = nextId++;
        queuedFrames.set(id, cb);
        return id;
      },
      cancelFrame: (id) => {
        queuedFrames.delete(id);
      },
      setIntervalFn: (cb) => {
        const id = nextId++;
        intervals.set(id, cb);
        return id;
      },
      clearIntervalFn: (id) => {
        intervals.delete(id);
      }
    }
  });

  const flushOneFrame = () => {
    const first = queuedFrames.entries().next().value as [number, () => void] | undefined;
    if (!first) return false;
    queuedFrames.delete(first[0]);
    first[1]();
    return true;
  };

  assert.equal(flushOneFrame(), true);
  assert.equal(drawCount, 1);
  assert.equal(queuedFrames.size, 1);

  animating = false;
  assert.equal(flushOneFrame(), true);
  assert.equal(drawCount, 2);
  assert.equal(queuedFrames.size, 0);
  assert.equal(intervals.size, 1);

  loop.triggerDraw();
  assert.equal(queuedFrames.size, 1);
  assert.equal(flushOneFrame(), true);
  assert.equal(drawCount, 3);
  assert.equal(queuedFrames.size, 0);

  hidden = true;
  visCb?.();
  assert.equal(queuedFrames.size, 0);
  assert.equal(intervals.size, 0);

  hidden = false;
  visCb?.();
  assert.equal(queuedFrames.size, 1);
  loop.dispose();
  assert.equal(queuedFrames.size, 0);
  assert.equal(intervals.size, 0);
});
