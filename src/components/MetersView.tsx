import React, { useEffect, useState } from 'react';
import { Radio, Square } from 'lucide-react';
import { audioEngine } from '../dsp/audioEngine';
import { PLUG_SPECS, computeWinVolDb } from '../dsp/biquad';
import { createVisibilityAwareInterval } from '../dsp/frameScheduler';
import type { MeterFrame, RigSettings } from '../types/audio';
import { AnalogVuMeter, RtaSpectrumCanvas, VectorscopeCanvas } from './MeterWidgets';

interface MetersViewProps {
  rig: RigSettings;
  effectivePreampDb: number;
  loopbackActive: boolean;
  onToggleLoopback: () => void;
}

export const MetersView: React.FC<MetersViewProps> = ({
  rig,
  effectivePreampDb,
  loopbackActive,
  onToggleLoopback
}) => {
  const [frame, setFrame] = useState<MeterFrame>(() => audioEngine.getMeterFrame());

  useEffect(() => {
    return createVisibilityAwareInterval(() => {
      setFrame(audioEngine.getMeterFrame());
    }, 80);
  }, []);

  const spec = PLUG_SPECS[rig.plug];
  const winDb = computeWinVolDb(rig.winVolumePct);
  const fullScaleSpl = rig.sensitivityDbVrms + 20 * Math.log10(spec.vrms) + winDb + effectivePreampDb;
  const avgRmsDb = 0.5 * (frame.rmsDbL + frame.rmsDbR);
  const hasSignal = frame.activeSource !== 'idle' && avgRmsDb > -82;
  const liveSpl = hasSignal ? Math.max(0, fullScaleSpl + avgRmsDb) : 0;
  const maxPeakDb = Math.max(frame.peakDbL, frame.peakDbR);
  const crestDb = Math.max(0, maxPeakDb - avgRmsDb);
  const safeHours = liveSpl >= 82 ? 8 / Math.pow(2, (liveSpl - 85) / 3) : null;
  const phasePct = ((frame.correlation + 1) / 2) * 100;

  return (
    <div className="scroll-view">
      <div className="hero-header">
        <div className="eq-toolbar-group">
          <h2 className="hero-title">实时监听仪表</h2>
          <span className={`tag ${frame.activeSource === 'loopback' ? 'optic' : frame.activeSource === 'internal' ? 'signal' : ''}`}>
            {frame.activeSource === 'loopback' ? '系统回环' : frame.activeSource === 'internal' ? '内部引擎' : '待机'}
          </span>
        </div>

        <button className={`btn ${loopbackActive ? 'btn-signal' : 'btn-primary'}`} onClick={onToggleLoopback}>
          {loopbackActive ? <><Square size={12} /> 停止回环监听</> : <><Radio size={13} /> 监听系统音频</>}
        </button>
      </div>

      <div className="meters-grid">
        <div className="panel" style={{ padding: 10 }}>
          <AnalogVuMeter channel="L" />
        </div>
        <div className="panel" style={{ padding: 10 }}>
          <AnalogVuMeter channel="R" />
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 10, marginBottom: 12 }}>
        <div className="stat-tile">
          <div className="rack-label">
            <span>声压</span>
            {safeHours !== null && <span className="mono" style={{ color: 'var(--signal)', fontSize: 10.5 }}>≤ {safeHours.toFixed(1)}h</span>}
          </div>
          <span className="mono" style={{ fontSize: 19, fontWeight: 700, whiteSpace: 'nowrap', color: !hasSignal ? 'var(--text-primary)' : liveSpl > 85 ? 'var(--danger)' : liveSpl > 78 ? 'var(--warn)' : 'var(--ok)' }}>
            {hasSignal ? liveSpl.toFixed(1) : '--.-'}
            <small style={{ fontSize: 10.5, fontWeight: 600, color: 'var(--text-secondary)', marginLeft: 3 }}>dB SPL</small>
          </span>
        </div>

        <div className="stat-tile">
          <span className="rack-label">瞬时响度</span>
          <span className="mono" style={{ fontSize: 19, fontWeight: 700, whiteSpace: 'nowrap' }}>
            {hasSignal ? frame.momentaryLufs.toFixed(1) : '-∞'}
            <small style={{ fontSize: 10.5, fontWeight: 600, color: 'var(--text-secondary)', marginLeft: 3 }}>LUFS</small>
          </span>
        </div>

        <div className="stat-tile">
          <div className="rack-label">
            <span>峰值</span>
            <span className="mono" style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>dBFS</span>
          </div>
          <span className="mono" style={{ fontSize: 20, fontWeight: 700, color: maxPeakDb > -1.2 ? 'var(--signal)' : 'var(--optic)' }}>
            {frame.peakDbL > -85 ? frame.peakDbL.toFixed(1) : '-∞'} / {frame.peakDbR > -85 ? frame.peakDbR.toFixed(1) : '-∞'}
          </span>
        </div>

        <div className="stat-tile">
          <span className="rack-label">动态波峰</span>
          <span className="mono" style={{ fontSize: 19, fontWeight: 700, whiteSpace: 'nowrap' }}>
            {hasSignal ? crestDb.toFixed(1) : '--.-'}
            <small style={{ fontSize: 10.5, fontWeight: 600, color: 'var(--text-secondary)', marginLeft: 3 }}>dB</small>
          </span>
        </div>

        <div className="stat-tile">
          <div className="rack-label">
            <span>相位 φ</span>
            <span className="mono" style={{ fontSize: 12, fontWeight: 700, color: frame.correlation < 0 ? 'var(--signal)' : 'var(--ok)' }}>
              {frame.correlation >= 0 ? '+' : ''}{frame.correlation.toFixed(2)}
            </span>
          </div>
          <div style={{ marginTop: 8 }}>
            <div className="phase-track">
              <div className="phase-mid" />
              <div className="phase-dot" style={{ left: `${phasePct}%`, background: frame.correlation < 0 ? 'var(--signal)' : 'var(--ok)' }} />
            </div>
          </div>
        </div>
      </div>

      <div className="meters-bottom">
        <div className="panel" style={{ padding: 12 }}>
          <div className="rack-label" style={{ marginBottom: 8 }}>RTA 频谱</div>
          <RtaSpectrumCanvas />
        </div>
        <div className="panel" style={{ padding: 12 }}>
          <div className="rack-label" style={{ marginBottom: 8 }}>M / S 向量</div>
          <VectorscopeCanvas />
        </div>
      </div>
    </div>
  );
};
