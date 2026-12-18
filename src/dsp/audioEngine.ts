import type { DspChain, GeneratorState, MeterFrame, TrackItem } from '../types/audio';
import { buildEffectiveBands, calcBiquad, computeEffectivePreampDb, dbToLinear, linearToDb } from './biquad';
import workletCode from './workletSource.js?raw';

export interface OutputDeviceOption {
  deviceId: string;
  label: string;
  isMoonriver: boolean;
}

class MeteorAudioEngine {
  private ctx: AudioContext | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private audioEl: HTMLAudioElement;
  private mediaSrc: MediaElementAudioSourceNode | null = null;
  private analyserMix: AnalyserNode | null = null;
  private analyserL: AnalyserNode | null = null;
  private analyserR: AnalyserNode | null = null;

  private loopbackStream: MediaStream | null = null;
  private loopbackSrc: MediaStreamAudioSourceNode | null = null;
  private loopbackMix: AnalyserNode | null = null;
  private loopbackL: AnalyserNode | null = null;
  private loopbackR: AnalyserNode | null = null;
  private lbBufL = new Float32Array(1024);
  private lbBufR = new Float32Array(1024);

  private initPromise: Promise<void> | null = null;
  private pendingConfig: { chain: DspChain; bypassed: boolean; extraGainDb: number; listeningSpl: number } | null = null;
  private masterGain = 0.85;
  private generator: GeneratorState = { mode: 'off', freq: 7500, gainDb: -28 };
  private sinkId = 'default';

  private loopA: number | null = null;
  private loopB: number | null = null;

  private latestMeter: MeterFrame = {
    rmsL: 0,
    rmsR: 0,
    peakL: 0,
    peakR: 0,
    rmsDbL: -90,
    rmsDbR: -90,
    peakDbL: -90,
    peakDbR: -90,
    correlation: 1,
    momentaryLufs: -70,
    clipped: false,
    activeSource: 'idle'
  };

  private loadedTrackId: string | null = null;
  private loadSeq = 0;
  private onPlaybackChange: (() => void) | null = null;
  private onTrackEnded: (() => void) | null = null;
  private onAudioError: ((msg: string) => void) | null = null;

  constructor() {
    this.audioEl = new Audio();
    this.audioEl.preload = 'auto';
    this.audioEl.addEventListener('timeupdate', () => {
      if (this.loopA !== null && this.loopB !== null && this.loopB > this.loopA + 0.15) {
        if (this.audioEl.currentTime >= this.loopB || this.audioEl.currentTime < this.loopA - 0.15) {
          this.audioEl.currentTime = this.loopA;
        }
      }
      this.onPlaybackChange?.();
    });
    this.audioEl.addEventListener('play', () => this.onPlaybackChange?.());
    this.audioEl.addEventListener('pause', () => this.onPlaybackChange?.());
    this.audioEl.addEventListener('ended', () => {
      this.onPlaybackChange?.();
      if (!this.audioEl.loop) this.onTrackEnded?.();
    });
    this.audioEl.addEventListener('loadedmetadata', () => this.onPlaybackChange?.());
    this.audioEl.addEventListener('error', () => {
      const code = this.audioEl.error?.code;
      if (code) this.onAudioError?.(`音频加载失败 (code ${code})`);
    });
  }

  setPlaybackListener(cb: (() => void) | null, onEnded?: (() => void) | null, onError?: ((msg: string) => void) | null) {
    this.onPlaybackChange = cb;
    if (onEnded !== undefined) this.onTrackEnded = onEnded;
    if (onError !== undefined) this.onAudioError = onError;
  }

  setLoopTrack(enabled: boolean) {
    this.audioEl.loop = enabled;
  }

  getLoadedTrackId(): string | null {
    return this.loadedTrackId;
  }

  getElement(): HTMLAudioElement {
    return this.audioEl;
  }

  getSampleRate(): number {
    return this.ctx?.sampleRate ?? 48000;
  }

  isReady(): boolean {
    return this.ctx !== null && this.workletNode !== null;
  }

  isLoopbackActive(): boolean {
    return this.loopbackStream !== null;
  }

  async ensureInit(): Promise<void> {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') await this.ctx.resume();
      return;
    }
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx({ latencyHint: 'interactive' });
      this.ctx = ctx;

      const blob = new Blob([workletCode], { type: 'application/javascript' });
      const blobUrl = URL.createObjectURL(blob);
      try {
        await ctx.audioWorklet.addModule(blobUrl);
      } finally {
        URL.revokeObjectURL(blobUrl);
      }

      const worklet = new AudioWorkletNode(ctx, 'meteor-dsp-processor', {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [2],
        channelCount: 2,
        channelCountMode: 'explicit'
      });
      this.workletNode = worklet;

      worklet.port.onmessage = (ev) => {
        const d = ev.data;
        if (!d) return;
        const active = !this.audioEl.paused || this.generator.mode !== 'off' || d.peakL > 1e-4 || d.peakR > 1e-4;
        this.latestMeter = {
          rmsL: d.rmsL,
          rmsR: d.rmsR,
          peakL: d.peakL,
          peakR: d.peakR,
          rmsDbL: Math.max(-90, linearToDb(d.rmsL)),
          rmsDbR: Math.max(-90, linearToDb(d.rmsR)),
          peakDbL: Math.max(-90, linearToDb(d.peakL)),
          peakDbR: Math.max(-90, linearToDb(d.peakR)),
          correlation: d.corr,
          momentaryLufs: Math.max(-70, d.momentaryLufs),
          clipped: Boolean(d.clipped),
          activeSource: active ? 'internal' : 'idle'
        };
      };

      const analyserMix = ctx.createAnalyser();
      analyserMix.fftSize = 4096;
      analyserMix.smoothingTimeConstant = 0.78;

      const splitter = ctx.createChannelSplitter(2);
      const analyserL = ctx.createAnalyser();
      analyserL.fftSize = 2048;
      analyserL.smoothingTimeConstant = 0.72;
      const analyserR = ctx.createAnalyser();
      analyserR.fftSize = 2048;
      analyserR.smoothingTimeConstant = 0.72;

      this.analyserMix = analyserMix;
      this.analyserL = analyserL;
      this.analyserR = analyserR;

      const mediaSrc = ctx.createMediaElementSource(this.audioEl);
      this.mediaSrc = mediaSrc;

      mediaSrc.connect(worklet);
      worklet.connect(analyserMix);
      worklet.connect(splitter);
      splitter.connect(analyserL, 0);
      splitter.connect(analyserR, 1);
      worklet.connect(ctx.destination);

      worklet.port.postMessage({ type: 'master', gain: this.masterGain });
      worklet.port.postMessage({ type: 'generator', ...this.generator });
      if (this.pendingConfig) {
        const p = this.pendingConfig;
        this.pushWorkletConfig(p.chain, p.bypassed, p.extraGainDb, p.listeningSpl);
      }

      if (this.sinkId && this.sinkId !== 'default') {
        await this.applySinkId(this.sinkId);
      }
      if (ctx.state === 'suspended') await ctx.resume();
    })();

    return this.initPromise;
  }

  private pushWorkletConfig(chain: DspChain, bypassed: boolean, extraGainDb: number, listeningSpl: number) {
    if (!this.workletNode || !this.ctx) return;
    if (bypassed) {
      this.workletNode.port.postMessage({
        type: 'config',
        stages: [],
        preamp: dbToLinear(extraGainDb),
        crossfeed: 'off',
        warmth: 0
      });
      return;
    }
    const sr = this.ctx.sampleRate;
    const effectiveBands = buildEffectiveBands(chain, listeningSpl);
    const stages = effectiveBands.slice(0, 20).map((b) => calcBiquad(b.type, b.freq, b.gain, b.q, sr));
    const preampDb = computeEffectivePreampDb(chain, sr, listeningSpl) + extraGainDb;
    this.workletNode.port.postMessage({
      type: 'config',
      stages,
      preamp: dbToLinear(preampDb),
      crossfeed: chain.crossfeed,
      warmth: chain.warmth / 100
    });
  }

  applyChain(chain: DspChain, opts: { bypassed?: boolean; extraGainDb?: number; listeningSpl?: number } = {}) {
    const payload = {
      chain,
      bypassed: Boolean(opts.bypassed),
      extraGainDb: opts.extraGainDb ?? 0,
      listeningSpl: opts.listeningSpl ?? 72
    };
    this.pendingConfig = payload;
    this.pushWorkletConfig(payload.chain, payload.bypassed, payload.extraGainDb, payload.listeningSpl);
  }

  setMasterVolume(linear: number) {
    this.masterGain = Math.max(0, Math.min(1, linear));
    this.workletNode?.port.postMessage({ type: 'master', gain: this.masterGain });
  }

  async setGenerator(gen: GeneratorState) {
    this.generator = { ...gen, gainDb: Math.min(-12, Math.max(-54, gen.gainDb)) };
    if (gen.mode !== 'off') {
      await this.ensureInit();
    }
    this.workletNode?.port.postMessage({ type: 'generator', ...this.generator });
  }

  async loadAndPlay(track: TrackItem, autoplay = true, startSec?: number) {
    const seq = ++this.loadSeq;
    await this.ensureInit();
    if (seq !== this.loadSeq) return;

    const isNew = this.loadedTrackId !== track.id;
    this.loopA = null;
    this.loopB = null;

    if (isNew) {
      this.audioEl.pause();
      this.audioEl.src = track.url;
      this.loadedTrackId = track.id;
      this.audioEl.load();

      if (typeof startSec === 'number' && startSec > 0) {
        await new Promise<void>((resolve) => {
          if (this.audioEl.readyState >= 1) {
            resolve();
            return;
          }
          const done = () => {
            this.audioEl.removeEventListener('loadedmetadata', done);
            this.audioEl.removeEventListener('error', done);
            resolve();
          };
          this.audioEl.addEventListener('loadedmetadata', done);
          this.audioEl.addEventListener('error', done);
          window.setTimeout(done, 2500);
        });
        if (seq !== this.loadSeq) return;
        if (Number.isFinite(this.audioEl.duration) && startSec < this.audioEl.duration - 2) {
          this.audioEl.currentTime = startSec;
        }
      }
    } else if (typeof startSec === 'number' && startSec > 0 && this.audioEl.currentTime < 1) {
      if (Number.isFinite(this.audioEl.duration) && startSec < this.audioEl.duration - 2) {
        this.audioEl.currentTime = startSec;
      }
    }

    if (autoplay && seq === this.loadSeq) {
      try {
        await this.audioEl.play();
      } catch {
        // Ignore rapid track switch interruption
      }
    }
    this.onPlaybackChange?.();
  }

  async togglePlay() {
    if (!this.audioEl.src) return;
    await this.ensureInit();
    if (this.audioEl.paused) await this.audioEl.play();
    else this.audioEl.pause();
  }

  pause() {
    this.audioEl.pause();
  }

  seek(sec: number) {
    if (!Number.isFinite(sec) || !this.audioEl.duration) return;
    this.audioEl.currentTime = Math.max(0, Math.min(this.audioEl.duration, sec));
  }

  setLoopRegion(a: number | null, b: number | null) {
    this.loopA = a;
    this.loopB = b;
  }

  getLoopRegion() {
    return { a: this.loopA, b: this.loopB };
  }

  async listOutputDevices(): Promise<OutputDeviceOption[]> {
    if (!navigator.mediaDevices?.enumerateDevices) return [];
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      return list
        .filter((d) => d.kind === 'audiooutput')
        .map((d, idx) => ({
          deviceId: d.deviceId,
          label: d.label || (d.deviceId === 'default' ? '系统默认输出设备' : `音频输出设备 ${idx + 1}`),
          isMoonriver: /moonriver|moondrop/i.test(d.label || '')
        }));
    } catch {
      return [];
    }
  }

  private async applySinkId(deviceId: string): Promise<boolean> {
    if (!this.ctx) return false;
    const anyCtx = this.ctx as unknown as { setSinkId?: (id: string) => Promise<void> };
    if (typeof anyCtx.setSinkId === 'function') {
      try {
        await anyCtx.setSinkId(deviceId === 'default' ? '' : deviceId);
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }

  async setSinkId(deviceId: string): Promise<boolean> {
    this.sinkId = deviceId;
    if (!this.ctx) return true;
    return this.applySinkId(deviceId);
  }

  /**
   * Starts silent visual-only Windows system loopback metering (never routed to destination).
   */
  async startLoopback(): Promise<{ ok: boolean; message?: string }> {
    try {
      await this.ensureInit();
      if (!this.ctx) return { ok: false, message: 'AudioContext 未初始化' };
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: true
      });
      // Immediately release video track; keep only audio loopback for visual analysis
      stream.getVideoTracks().forEach((t) => t.stop());
      const audioTracks = stream.getAudioTracks();
      if (audioTracks.length === 0) {
        return { ok: false, message: '未获取到系统回环音频轨。' };
      }

      this.stopLoopback();
      this.loopbackStream = new MediaStream(audioTracks);
      const src = this.ctx.createMediaStreamSource(this.loopbackStream);
      const mix = this.ctx.createAnalyser();
      mix.fftSize = 4096;
      mix.smoothingTimeConstant = 0.78;
      const split = this.ctx.createChannelSplitter(2);
      const aL = this.ctx.createAnalyser();
      aL.fftSize = 2048;
      const aR = this.ctx.createAnalyser();
      aR.fftSize = 2048;

      src.connect(mix);
      src.connect(split);
      split.connect(aL, 0);
      split.connect(aR, 1);
      // IMPORTANT: NEVER connect loopback to ctx.destination (prevents feedback loop!)

      this.loopbackSrc = src;
      this.loopbackMix = mix;
      this.loopbackL = aL;
      this.loopbackR = aR;

      audioTracks[0].addEventListener('ended', () => this.stopLoopback());
      return { ok: true };
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : '系统回环捕获被取消或不受支持。' };
    }
  }

  stopLoopback() {
    this.loopbackSrc?.disconnect();
    this.loopbackSrc = null;
    this.loopbackMix = null;
    this.loopbackL = null;
    this.loopbackR = null;
    if (this.loopbackStream) {
      this.loopbackStream.getTracks().forEach((t) => t.stop());
      this.loopbackStream = null;
    }
  }

  getMeterFrame(): MeterFrame {
    if (this.loopbackL && this.loopbackR && this.latestMeter.activeSource === 'idle') {
      this.loopbackL.getFloatTimeDomainData(this.lbBufL);
      this.loopbackR.getFloatTimeDomainData(this.lbBufR);
      let sL = 0, sR = 0, sLR = 0, pL = 0, pR = 0;
      const n = this.lbBufL.length;
      for (let i = 0; i < n; i++) {
        const l = this.lbBufL[i];
        const r = this.lbBufR[i];
        sL += l * l;
        sR += r * r;
        sLR += l * r;
        if (Math.abs(l) > pL) pL = Math.abs(l);
        if (Math.abs(r) > pR) pR = Math.abs(r);
      }
      const rmsL = Math.sqrt(sL / n);
      const rmsR = Math.sqrt(sR / n);
      const denom = Math.sqrt(sL * sR);
      const corr = denom > 1e-10 ? Math.max(-1, Math.min(1, sLR / denom)) : 1;
      const monoRms = Math.sqrt(0.5 * (rmsL * rmsL + rmsR * rmsR));
      return {
        rmsL,
        rmsR,
        peakL: pL,
        peakR: pR,
        rmsDbL: Math.max(-90, linearToDb(rmsL)),
        rmsDbR: Math.max(-90, linearToDb(rmsR)),
        peakDbL: Math.max(-90, linearToDb(pL)),
        peakDbR: Math.max(-90, linearToDb(pR)),
        correlation: corr,
        momentaryLufs: Math.max(-70, -0.691 + linearToDb(monoRms)),
        clipped: pL >= 0.995 || pR >= 0.995,
        activeSource: 'loopback'
      };
    }
    return this.latestMeter;
  }

  getSpectrumDb(out: Float32Array): { active: boolean; sampleRate: number } {
    const useLoopback = this.loopbackMix && this.latestMeter.activeSource === 'idle';
    const node = useLoopback ? this.loopbackMix : this.analyserMix;
    if (!node || !this.ctx) return { active: false, sampleRate: 48000 };
    if (!useLoopback && this.latestMeter.activeSource === 'idle') {
      return { active: false, sampleRate: this.ctx.sampleRate };
    }
    node.getFloatFrequencyData(out as Float32Array<ArrayBuffer>);
    return { active: true, sampleRate: this.ctx.sampleRate };
  }

  getStereoTimeDomain(outL: Float32Array, outR: Float32Array): boolean {
    const useLoopback = this.loopbackL && this.loopbackR && this.latestMeter.activeSource === 'idle';
    const aL = useLoopback ? this.loopbackL : this.analyserL;
    const aR = useLoopback ? this.loopbackR : this.analyserR;
    if (!aL || !aR) return false;
    if (!useLoopback && this.latestMeter.activeSource === 'idle') return false;
    aL.getFloatTimeDomainData(outL as Float32Array<ArrayBuffer>);
    aR.getFloatTimeDomainData(outR as Float32Array<ArrayBuffer>);
    return true;
  }
}

export const audioEngine = new MeteorAudioEngine();
