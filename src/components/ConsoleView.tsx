import React, { useMemo, useState } from 'react';
import {
  Activity,
  Copy,
  Eye,
  Plus,
  RotateCcw,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload
} from 'lucide-react';
import {
  CROSSFEED_SPECS,
  MAX_USER_PEQ_BANDS,
  clamp,
  computeChainPeakDb,
  computeEffectivePreampDb,
  computeSplMetrics,
  tryAppendUserBand
} from '../dsp/biquad';
import type {
  CrossfeedMode,
  CurveDataset,
  DspChain,
  EqBand,
  FilterType,
  RigSettings,
  SlotId
} from '../types/audio';
import { EqCanvas, type GraphMode } from './EqCanvas';
import { MiniRackMeter } from './MeterWidgets';
import { RotaryKnob } from './RotaryKnob';

interface ConsoleViewProps {
  chain: DspChain;
  slot: SlotId;
  bypassed: boolean;
  loudnessMatch: boolean;
  loudnessDeltaDb: number;
  activePresetName: string;
  freqs: number[];
  measurements: CurveDataset[];
  targets: CurveDataset[];
  personalTarget?: number[] | null;
  rig: RigSettings;
  sampleRate: number;
  onChangeChain: (next: DspChain) => void;
  onSwitchSlot: (slot: SlotId) => void;
  onCopySlot: () => void;
  onToggleBypass: () => void;
  onToggleLoudnessMatch: () => void;
  onUpdateRig: (patch: Partial<RigSettings>) => void;
  onSavePreset: () => void;
  onImportFr: () => void;
  onResetFlat: () => void;
  onGoDiscovery: () => void;
  onNotify: (msg: string, kind?: 'ok' | 'warn' | 'danger') => void;
}

const FILTER_LABELS: Record<FilterType, string> = {
  PK: 'PK 峰值',
  LSC: 'LSC 低架',
  HSC: 'HSC 高架',
  LP: 'LP 低通',
  HP: 'HP 高通'
};

export const ConsoleView: React.FC<ConsoleViewProps> = ({
  chain,
  slot,
  bypassed,
  loudnessMatch,
  loudnessDeltaDb,
  activePresetName,
  freqs,
  measurements,
  targets,
  personalTarget,
  rig,
  sampleRate,
  onChangeChain,
  onSwitchSlot,
  onCopySlot,
  onToggleBypass,
  onToggleLoudnessMatch,
  onUpdateRig,
  onSavePreset,
  onImportFr,
  onResetFlat,
  onGoDiscovery,
  onNotify
}) => {
  const [graphMode, setGraphMode] = useState<GraphMode>('overlay');
  const [showRta, setShowRta] = useState(true);
  const [showTarget, setShowTarget] = useState(true);
  const [selectedBandId, setSelectedBandId] = useState<string | null>(chain.bands[0]?.id ?? null);

  const measurement = useMemo(
    () => measurements.find((m) => m.id === rig.measurementId) || measurements[0],
    [measurements, rig.measurementId]
  );
  const target = useMemo(
    () => targets.find((t) => t.id === rig.targetId) || null,
    [targets, rig.targetId]
  );

  const roughSpl = useMemo(
    () => computeSplMetrics({
      plug: rig.plug,
      winVolumePct: rig.winVolumePct,
      preampDb: chain.preampDb,
      sensitivityDbVrms: rig.sensitivityDbVrms,
      impedanceOhm: rig.impedanceOhm,
      referenceLufs: rig.referenceLufs
    }).rmsSpl,
    [rig, chain.preampDb]
  );

  const peakDb = useMemo(() => computeChainPeakDb(chain, sampleRate, roughSpl), [chain, sampleRate, roughSpl]);
  const effectivePreamp = useMemo(() => computeEffectivePreampDb(chain, sampleRate, roughSpl), [chain, sampleRate, roughSpl]);
  const spl = useMemo(
    () => computeSplMetrics({
      plug: rig.plug,
      winVolumePct: rig.winVolumePct,
      preampDb: bypassed ? 0 : effectivePreamp,
      sensitivityDbVrms: rig.sensitivityDbVrms,
      impedanceOhm: rig.impedanceOhm,
      referenceLufs: rig.referenceLufs
    }),
    [rig, bypassed, effectivePreamp]
  );

  const updateBand = (id: string, patch: Partial<EqBand>) => {
    onChangeChain({
      ...chain,
      bands: chain.bands.map((b) => (b.id === id ? { ...b, ...patch } : b))
    });
  };

  const addBand = (freq = 1000, gain = 0) => {
    const id = `b_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
    const next: EqBand = { id, enabled: true, type: 'PK', freq: clamp(freq, 20, 20000), gain: clamp(gain, -12, 12), q: 1.4 };
    const res = tryAppendUserBand(chain, next);
    if (!res.ok) {
      onNotify(res.message, 'warn');
      return;
    }
    onChangeChain(res.chain);
    setSelectedBandId(id);
  };

  const removeBand = (id: string) => {
    onChangeChain({ ...chain, bands: chain.bands.filter((b) => b.id !== id) });
    if (selectedBandId === id) setSelectedBandId(null);
  };

  const splColor = spl.zone === 'danger' ? 'var(--danger)' : spl.zone === 'loud' ? 'var(--warn)' : spl.zone === 'quiet' ? 'var(--optic)' : 'var(--ok)';

  return (
    <div className="console-grid">
      <div className="console-main">
        {/* Interactive EQ & FR Graph Panel */}
        <section className="panel eq-panel">
          <div className="eq-toolbar">
            <div className="eq-toolbar-group">
              <div className="seg">
                <button className={`seg-btn ${graphMode === 'overlay' ? 'active-ink' : ''}`} onClick={() => setGraphMode('overlay')}>
                  叠加
                </button>
                <button className={`seg-btn ${graphMode === 'delta' ? 'active-optic' : ''}`} onClick={() => setGraphMode('delta')}>
                  纯 EQ
                </button>
                <button className={`seg-btn ${graphMode === 'fr' ? 'active-ink' : ''}`} onClick={() => setGraphMode('fr')}>
                  711 频响
                </button>
              </div>
              <span className="tag ink">{activePresetName}</span>
            </div>

            <div className="eq-toolbar-group">
              <select
                className="select"
                value={rig.measurementId}
                onChange={(e) => onUpdateRig({ measurementId: e.target.value })}
                title="选择 Moondrop Meteor 实测频响数据源（IEC 60318-4 / 711）"
              >
                {measurements.map((m) => (
                  <option key={m.id} value={m.id}>{m.short}</option>
                ))}
              </select>

              <select
                className="select"
                value={rig.targetId}
                onChange={(e) => onUpdateRig({ targetId: e.target.value })}
                title="选择目标参考曲线"
              >
                {targets.map((t) => (
                  <option key={t.id} value={t.id}>{t.short}</option>
                ))}
                <option value="none">隐藏目标</option>
              </select>

              <button className={`btn btn-sm ${showTarget ? 'btn-optic-soft' : ''}`} onClick={() => setShowTarget((v) => !v)}>
                <Eye size={12} /> 目标
              </button>
              <button className={`btn btn-sm ${showRta ? 'btn-optic-soft' : ''}`} onClick={() => setShowRta((v) => !v)}>
                <Activity size={12} /> RTA
              </button>
              <button className="btn btn-sm" onClick={onImportFr}>
                <Upload size={12} /> 导入
              </button>
            </div>
          </div>

          <EqCanvas
            chain={chain}
            bypassed={bypassed}
            selectedBandId={selectedBandId}
            freqs={freqs}
            measurement={measurement}
            target={rig.targetId === 'none' ? null : target}
            personalTarget={personalTarget}
            graphMode={graphMode}
            showRta={showRta}
            showTarget={showTarget}
            sampleRate={sampleRate}
            listeningSpl={spl.rmsSpl}
            onSelectBand={setSelectedBandId}
            onUpdateBand={updateBand}
            onAddBand={addBand}
          />
        </section>

        {/* Parametric Filter Bands Table */}
        <section className="panel bands-panel">
          <div className="panel-header" style={{ padding: '7px 12px' }}>
            <div className="panel-title">参量均衡</div>
            <div className="eq-toolbar-group">
              <button className="btn btn-sm btn-primary" onClick={onGoDiscovery}>
                <Sparkles size={12} /> 寻音盲测
              </button>
              <button
                className="btn btn-sm"
                onClick={() => addBand(1000, 0)}
                title={`最多可添加 ${MAX_USER_PEQ_BANDS} 段自定义 PEQ`}
              >
                <Plus size={12} /> 频点 ({chain.bands.length}/{MAX_USER_PEQ_BANDS})
              </button>
              <button className="btn btn-sm" onClick={onSavePreset}>
                <Save size={12} /> 保存
              </button>
              <button className="btn btn-sm btn-ghost" onClick={onResetFlat}>
                <RotateCcw size={12} /> 归零
              </button>
            </div>
          </div>

          <div className="bands-scroll">
            <table className="bands-table">
              <thead>
                <tr>
                  <th style={{ width: 34 }}>#</th>
                  <th style={{ width: 96 }}>类型</th>
                  <th style={{ width: 88 }}>Hz</th>
                  <th>dB</th>
                  <th style={{ width: 72 }}>Q</th>
                  <th>备注</th>
                  <th style={{ width: 36 }}></th>
                </tr>
              </thead>
              <tbody>
                {chain.bands.map((b, i) => (
                  <tr
                    key={b.id}
                    className={`${selectedBandId === b.id ? 'selected' : ''} ${!b.enabled ? 'disabled' : ''}`}
                    onClick={() => setSelectedBandId(b.id)}
                  >
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span
                          className={`band-dot ${b.enabled ? '' : 'off'}`}
                          onClick={(e) => { e.stopPropagation(); updateBand(b.id, { enabled: !b.enabled }); }}
                          title={b.enabled ? '点击禁用此频段' : '点击启用此频段'}
                        />
                        <span className="mono" style={{ color: 'var(--text-muted)', fontSize: 10.5 }}>{i + 1}</span>
                      </div>
                    </td>
                    <td>
                      <select
                        className="select"
                        style={{ height: 23, width: 88, fontSize: 11 }}
                        value={b.type}
                        onChange={(e) => updateBand(b.id, { type: e.target.value as FilterType })}
                      >
                        {(Object.keys(FILTER_LABELS) as FilterType[]).map((ft) => (
                          <option key={ft} value={ft}>{FILTER_LABELS[ft]}</option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <input
                        type="number"
                        className="num-input"
                        min={20}
                        max={20000}
                        step={b.freq >= 1000 ? 10 : 1}
                        value={Math.round(b.freq)}
                        onChange={(e) => updateBand(b.id, { freq: clamp(Number(e.target.value) || 20, 20, 20000) })}
                      />
                    </td>
                    <td>
                      {b.type === 'LP' || b.type === 'HP' ? (
                        <span className="mono" style={{ color: 'var(--text-secondary)', fontSize: 11 }}>—</span>
                      ) : (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <input
                            type="range"
                            className="slider optic"
                            min={-12}
                            max={12}
                            step={0.1}
                            value={b.gain}
                            onChange={(e) => updateBand(b.id, { gain: Number(e.target.value) })}
                          />
                          <input
                            type="number"
                            className="num-input"
                            style={{ width: 56 }}
                            min={-18}
                            max={18}
                            step={0.1}
                            value={b.gain}
                            onChange={(e) => updateBand(b.id, { gain: clamp(Number(e.target.value) || 0, -18, 18) })}
                          />
                        </div>
                      )}
                    </td>
                    <td>
                      <input
                        type="number"
                        className="num-input"
                        style={{ width: 60 }}
                        min={0.25}
                        max={16}
                        step={0.05}
                        value={b.q}
                        onChange={(e) => updateBand(b.id, { q: clamp(Number(e.target.value) || 0.71, 0.25, 16) })}
                      />
                    </td>
                    <td>
                      <input
                        type="text"
                        className="input"
                        style={{ height: 22, width: '100%', background: 'transparent', borderColor: 'transparent', fontSize: 11, color: 'var(--text-secondary)' }}
                        placeholder=""
                        value={b.label || ''}
                        onChange={(e) => updateBand(b.id, { label: e.target.value })}
                      />
                    </td>
                    <td>
                      <button
                        className="btn btn-ghost btn-icon"
                        style={{ height: 22, width: 22 }}
                        onClick={(e) => { e.stopPropagation(); removeBand(b.id); }}
                        title="删除频段"
                      >
                        <Trash2 size={12} />
                      </button>
                    </td>
                  </tr>
                ))}
                {chain.bands.length === 0 && (
                  <tr>
                    <td colSpan={7} style={{ textAlign: 'center', padding: 20, color: 'var(--text-secondary)' }}>
                      <button className="btn btn-sm" onClick={() => addBand(1000, 0)}><Plus size={12} /> 添加首个频点</button>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* Right Precision Master Rack */}
      <aside className="master-rack">
        {/* A / B / Bypass Switcher */}
        <div className="panel rack-box">
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr auto', gap: 5 }}>
            <button className={`btn ${!bypassed && slot === 'A' ? 'btn-signal' : ''}`} onClick={() => onSwitchSlot('A')}>
              A
            </button>
            <button className={`btn ${!bypassed && slot === 'B' ? 'btn-optic' : ''}`} onClick={() => onSwitchSlot('B')}>
              B
            </button>
            <button className={`btn ${bypassed ? 'btn-primary' : ''}`} onClick={onToggleBypass}>
              直通
            </button>
            <button className="btn btn-icon" onClick={onCopySlot} title={`复制到 ${slot === 'A' ? 'B' : 'A'}`}>
              <Copy size={12} />
            </button>
          </div>
          <div className="toggle-row" onClick={onToggleLoudnessMatch}>
            <span>
              响度匹配
              {loudnessMatch && Math.abs(loudnessDeltaDb) >= 0.05 && (
                <span className="mono" style={{ color: 'var(--optic)', marginLeft: 6, fontSize: 10.5 }}>
                  {loudnessDeltaDb > 0 ? `+${loudnessDeltaDb.toFixed(1)}` : loudnessDeltaDb.toFixed(1)} dB
                </span>
              )}
            </span>
            <span className={`switch optic ${loudnessMatch ? 'on' : ''}`} />
          </div>
        </div>

        {/* Gain Staging & SPL Headroom */}
        <div className="panel rack-box">
          <div className="rack-label">
            <span>前置增益</span>
            <span className="mono" style={{ color: splColor }}>{spl.rmsSpl.toFixed(0)} dB SPL</span>
          </div>
          <div className="big-readout">
            <div>
              <span className="big-readout-num" style={{ color: bypassed ? 'var(--text-muted)' : 'var(--text-primary)' }}>
                {bypassed ? '0.0' : effectivePreamp.toFixed(1)}
              </span>
              <span className="big-readout-unit">dB</span>
            </div>
            <div style={{ textAlign: 'right', fontSize: 10.5, color: 'var(--text-secondary)' }} className="mono">
              <div>+{peakDb.toFixed(1)} dB</div>
              <div>{spl.vrms.toFixed(3)} V</div>
            </div>
          </div>

          {!chain.autoPreamp && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <input
                type="range"
                className="slider"
                min={-15}
                max={0}
                step={0.1}
                value={chain.preampDb}
                onChange={(e) => onChangeChain({ ...chain, preampDb: Number(e.target.value) })}
              />
            </div>
          )}

          <div className="toggle-row" onClick={() => onChangeChain({ ...chain, autoPreamp: !chain.autoPreamp })}>
            <span>自动防削波</span>
            <span className={`switch ${chain.autoPreamp ? 'on' : ''}`} />
          </div>
          <div className="toggle-row" onClick={() => onChangeChain({ ...chain, limiterGuard: !chain.limiterGuard })}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <ShieldCheck size={12} color="var(--ok)" /> 限幅余量 −1.5 dB
            </span>
            <span className={`switch ${chain.limiterGuard ? 'on' : ''}`} />
          </div>
        </div>

        {/* Tonal Macros & Analog Stage */}
        <div className="panel rack-box">
          <div className="knobs-grid">
            <RotaryKnob
              label="次低频"
              value={chain.subBassDb}
              min={-6}
              max={6}
              step={0.1}
              bipolar
              accent="signal"
              formatValue={(v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)} dB`}
              onChange={(v) => onChangeChain({ ...chain, subBassDb: v })}
            />
            <RotaryKnob
              label="明暗倾斜"
              value={chain.tiltDb}
              min={-3}
              max={3}
              step={0.1}
              bipolar
              accent="optic"
              formatValue={(v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)} dB`}
              onChange={(v) => onChangeChain({ ...chain, tiltDb: v })}
            />
            <RotaryKnob
              label="偶次谐波"
              value={chain.warmth}
              min={0}
              max={100}
              step={1}
              accent="ink"
              formatValue={(v) => `${Math.round(v)}%`}
              onChange={(v) => onChangeChain({ ...chain, warmth: v })}
            />
            <RotaryKnob
              label="等响度"
              value={chain.loudness}
              min={0}
              max={100}
              step={1}
              accent="optic"
              formatValue={(v) => `${Math.round(v)}%`}
              onChange={(v) => onChangeChain({ ...chain, loudness: v })}
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 2 }}>
            <div className="rack-label">
              <span>BS2B 声场</span>
            </div>
            <div className="seg" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)' }}>
              {(['off', 'subtle', 'cmoy', 'meier'] as CrossfeedMode[]).map((cm) => (
                <button
                  key={cm}
                  className={`seg-btn ${chain.crossfeed === cm ? 'active-ink' : ''}`}
                  style={{ padding: '4px 2px', fontSize: 10 }}
                  title={CROSSFEED_SPECS[cm].desc}
                  onClick={() => onChangeChain({ ...chain, crossfeed: cm })}
                >
                  {CROSSFEED_SPECS[cm].short}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Live Output Telemetry */}
        <div className="panel rack-box">
          <div className="rack-label">
            <span>输出电平</span>
            <span className="mono">{(sampleRate / 1000).toFixed(sampleRate % 1000 === 0 ? 0 : 1)} kHz</span>
          </div>
          <MiniRackMeter />
        </div>
      </aside>
    </div>
  );
};
