import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  ExternalLink,
  FolderOpen,
  Info,
  RefreshCw,
  Sliders,
  XCircle
} from 'lucide-react';
import {
  bindApoInclude,
  openApoConfigurator,
  openApoFolder,
  openExternal,
  openSoundPanel,
  restartAudioService,
  saveTextFile
} from '../bridge/native';
import { CS43198_FILTERS } from '../data/presets';
import { PLUG_SPECS, computeEffectivePreampDb, computeSplMetrics, formatEqualizerApo } from '../dsp/biquad';
import type { DspChain, HardwareScan, PlugMode, RigSettings } from '../types/audio';

interface HardwareViewProps {
  scan: HardwareScan | null;
  scanning: boolean;
  chain: DspChain;
  rig: RigSettings;
  activePresetName: string;
  apoSyncMsg: string;
  onRefresh: () => void;
  onUpdateRig: (patch: Partial<RigSettings>) => void;
  onForceSyncApo: () => void;
  onNotify: (msg: string, kind?: 'ok' | 'warn' | 'danger') => void;
}

export const HardwareView: React.FC<HardwareViewProps> = ({
  scan,
  scanning,
  chain,
  rig,
  activePresetName,
  onRefresh,
  onUpdateRig,
  onForceSyncApo,
  onNotify
}) => {
  const [showInstallGuide, setShowInstallGuide] = useState(false);

  const preampDb = useMemo(() => computeEffectivePreampDb(chain, 96000, 72), [chain]);
  const spl = useMemo(
    () => computeSplMetrics({
      plug: rig.plug,
      winVolumePct: rig.winVolumePct,
      preampDb,
      sensitivityDbVrms: rig.sensitivityDbVrms,
      impedanceOhm: rig.impedanceOhm,
      referenceLufs: rig.referenceLufs
    }),
    [rig, preampDb]
  );

  const apoScript = useMemo(
    () => formatEqualizerApo(chain, { devicePattern: rig.devicePattern, profileName: activePresetName }),
    [chain, rig.devicePattern, activePresetName]
  );

  const score = scan?.score ?? 0;
  const scoreColor = score >= 85 ? '#1d7648' : score >= 55 ? '#a65208' : '#cf4223';
  const r = 46;
  const circ = 2 * Math.PI * r;
  const offset = circ * (1 - score / 100);

  const handleAction = async (action: string) => {
    if (action === 'open-sound-panel') {
      await openSoundPanel();
    } else if (action === 'open-apo-configurator') {
      const res = await openApoConfigurator();
      if (!res.ok) onNotify(res.message || '打开失败', 'warn');
    } else if (action === 'bind-apo-config') {
      const res = await bindApoInclude();
      onNotify(res.message || (res.ok ? '挂载成功' : '挂载失败'), res.ok ? 'ok' : 'warn');
      if (res.ok) {
        onForceSyncApo();
        onRefresh();
      }
    } else if (action === 'install-apo') {
      setShowInstallGuide(true);
    } else if (action === 'open-driver-page') {
      await openExternal('https://moondroplab.com/cn/download');
    }
  };

  const copyText = async (txt: string, label: string) => {
    try {
      await navigator.clipboard.writeText(txt);
      onNotify(`已复制${label}`, 'ok');
    } catch {
      onNotify('复制失败', 'warn');
    }
  };

  const wingetCmd = 'https://sourceforge.net/projects/equalizerapo/files/latest/download';

  return (
    <div className="scroll-view">
      <div className="hero-header">
        <h2 className="hero-title">设备诊断</h2>
        <div className="eq-toolbar-group">
          {scan?.apo.installed && (
            <button
              className="btn"
              onClick={async () => {
                await restartAudioService();
                onNotify('已请求重启 Windows 音频服务，约 2 秒后生效', 'ok');
              }}
            >
              重启音频服务
            </button>
          )}
          <button className="btn" onClick={() => openSoundPanel()}>
            <Sliders size={13} /> 声音控制面板
          </button>
          <button className="btn btn-primary" onClick={onRefresh} disabled={scanning}>
            <RefreshCw size={13} /> {scanning ? '扫描中' : '重新扫描'}
          </button>
        </div>
      </div>

      <div className="hw-top-grid">
        <div className="panel" style={{ padding: 20, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 16 }}>
          <svg width="118" height="118" viewBox="0 0 118 118">
            <circle cx="59" cy="59" r={r} fill="none" stroke="#d5d9e0" strokeWidth="8" />
            <circle
              cx="59"
              cy="59"
              r={r}
              fill="none"
              stroke={scoreColor}
              strokeWidth="8"
              strokeLinecap="round"
              strokeDasharray={circ}
              strokeDashoffset={offset}
              transform="rotate(-90 59 59)"
              style={{ transition: 'stroke-dashoffset 0.45s ease' }}
            />
            <text x="59" y="61" textAnchor="middle" dominantBaseline="middle" fill="#14171c" fontFamily="JetBrains Mono" fontSize="30" fontWeight="700">
              {score}
            </text>
          </svg>

          <div style={{ textAlign: 'center' }}>
            <div style={{ fontSize: 14, fontWeight: 700 }}>{scan?.device.model || '—'}</div>
            {scan?.device.vid && (
              <div className="mono" style={{ fontSize: 11, fontWeight: 500, color: 'var(--text-secondary)', marginTop: 2 }}>
                {scan.device.vid}:{scan.device.pid} · {scan.device.driver}
              </div>
            )}
          </div>

          <div style={{ width: '100%', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <div className="stat-tile-inset">
              <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-secondary)' }}>位深</span>
              <span className="mono" style={{ fontSize: 16, fontWeight: 700, color: (scan?.device.format?.bitsPerSample ?? 0) >= 24 ? 'var(--ok)' : 'var(--signal)' }}>
                {scan?.device.format ? `${scan.device.format.bitsPerSample}-bit` : '--'}
              </span>
            </div>
            <div className="stat-tile-inset">
              <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-secondary)' }}>采样率</span>
              <span className="mono" style={{ fontSize: 16, fontWeight: 700 }}>
                {scan?.device.format ? `${(scan.device.format.sampleRate / 1000).toFixed(0)} kHz` : '--'}
              </span>
            </div>
          </div>
        </div>

        <div className="panel" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 9 }}>
          <div className="rack-label" style={{ marginBottom: 2 }}>音频链路</div>
          {(scan?.checks || []).map((c) => {
            const Icon = c.severity === 'ok' ? CheckCircle2 : c.severity === 'critical' ? XCircle : c.severity === 'warn' ? AlertTriangle : Info;
            const col = c.severity === 'ok' ? 'var(--ok)' : c.severity === 'critical' ? 'var(--signal)' : c.severity === 'warn' ? 'var(--warn)' : 'var(--optic)';
            return (
              <div key={c.id} className={`check-item ${c.severity}`}>
                <Icon size={17} color={col} style={{ flexShrink: 0 }} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 600 }}>{c.title}</div>
                  {c.severity !== 'ok' && (
                    <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2, lineHeight: 1.5 }}>{c.detail}</div>
                  )}
                </div>
                {c.action && c.actionLabel && (
                  <button className={`btn btn-sm ${c.severity === 'critical' ? 'btn-primary' : ''}`} onClick={() => handleAction(c.action!)}>
                    {c.actionLabel}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {(showInstallGuide || (scan && !scan.apo.installed)) && (
        <div className="panel" style={{ padding: 16, marginBottom: 14 }}>
          <div className="rack-label" style={{ marginBottom: 10 }}>
            <span>全局调音 · Equalizer APO</span>
            <button className="btn btn-sm" onClick={() => openExternal('https://sourceforge.net/projects/equalizerapo/')}>
              <ExternalLink size={12} /> 官网下载
            </button>
          </div>
          <div className="stepper-grid">
            <div className="step-card">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600, fontSize: 12.5 }}>
                <span className="step-num">1</span> 安装引擎
              </div>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <button className="btn btn-sm btn-primary" style={{ flex: 1 }} onClick={() => openExternal(wingetCmd)}>
                  <ExternalLink size={12} /> 下载官方安装包
                </button>
              </div>
            </div>
            <div className="step-card">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600, fontSize: 12.5 }}>
                <span className="step-num">2</span> 勾选设备并重启
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                Device Selector → 勾选 <strong className="mono">Moonriver2 Ti</strong>
              </div>
            </div>
            <div className="step-card">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600, fontSize: 12.5 }}>
                <span className="step-num">3</span> 挂载并切换全局
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                重新扫描 → 一键挂载 → 左侧切至「全局」
              </div>
            </div>
          </div>
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, marginBottom: 14 }}>
        <div className="panel" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="panel-title">推力与声压</div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 5 }}>
            {(Object.keys(PLUG_SPECS) as PlugMode[]).map((pm) => (
              <button key={pm} className={`btn btn-sm ${rig.plug === pm ? 'btn-primary' : ''}`} onClick={() => onUpdateRig({ plug: pm })}>
                {PLUG_SPECS[pm].short}
              </button>
            ))}
          </div>

          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, fontWeight: 500, marginBottom: 5 }}>
              <span>总音量</span>
              <span className="mono">{rig.winVolumePct}% ({spl.winVolDb.toFixed(1)} dB)</span>
            </div>
            <input
              type="range"
              className="slider"
              min={2}
              max={100}
              step={1}
              value={rig.winVolumePct}
              onChange={(e) => onUpdateRig({ winVolumePct: Number(e.target.value) })}
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
            <div>
              <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 3 }}>dB/Vrms</div>
              <input type="number" className="input mono" style={{ width: '100%' }} value={rig.sensitivityDbVrms} step={0.5} onChange={(e) => onUpdateRig({ sensitivityDbVrms: Number(e.target.value) || 120 })} />
            </div>
            <div>
              <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 3 }}>Ω</div>
              <input type="number" className="input mono" style={{ width: '100%' }} value={rig.impedanceOhm} step={0.5} onChange={(e) => onUpdateRig({ impedanceOhm: Number(e.target.value) || 18.5 })} />
            </div>
            <div>
              <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 3 }}>LUFS</div>
              <select className="select" style={{ width: '100%' }} value={rig.referenceLufs} onChange={(e) => onUpdateRig({ referenceLufs: Number(e.target.value) })}>
                <option value={-10}>−10 流行</option>
                <option value={-14}>−14 流媒体</option>
                <option value={-18}>−18 古典</option>
              </select>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
            <div className="stat-tile-inset">
              <span style={{ fontSize: 10.5, fontWeight: 600, color: 'var(--text-secondary)' }}>电压</span>
              <span className="mono" style={{ fontSize: 14, fontWeight: 700 }}>{spl.vrms.toFixed(3)} V</span>
            </div>
            <div className="stat-tile-inset">
              <span style={{ fontSize: 10.5, fontWeight: 600, color: 'var(--text-secondary)' }}>功率</span>
              <span className="mono" style={{ fontSize: 14, fontWeight: 700 }}>{spl.powerMw.toFixed(2)} mW</span>
            </div>
            <div className="stat-tile-inset">
              <span style={{ fontSize: 10.5, fontWeight: 600, color: 'var(--text-secondary)' }}>峰值</span>
              <span className="mono" style={{ fontSize: 14, fontWeight: 700 }}>{spl.peakSpl.toFixed(1)} dB</span>
            </div>
            <div className="stat-tile-inset">
              <span style={{ fontSize: 10.5, fontWeight: 600, color: 'var(--text-secondary)' }}>均值</span>
              <span className="mono" style={{ fontSize: 14, fontWeight: 700, color: spl.rmsSpl > 85 ? 'var(--signal)' : 'var(--ok)' }}>{spl.rmsSpl.toFixed(1)} dB</span>
            </div>
          </div>
        </div>

        <div className="panel" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="panel-title">APO 脚本</span>
            <div style={{ display: 'flex', gap: 6 }}>
              <button className="btn btn-sm" onClick={() => copyText(apoScript, '脚本')}>
                <Copy size={11} /> 复制
              </button>
              <button className="btn btn-sm" onClick={() => saveTextFile('meteor-studio.txt', apoScript)}>
                导出
              </button>
              {scan?.apo.installed && (
                <>
                  <button className="btn btn-sm btn-primary" onClick={onForceSyncApo}>写入</button>
                  <button className="btn btn-sm btn-icon" onClick={() => openApoFolder()}>
                    <FolderOpen size={12} />
                  </button>
                </>
              )}
            </div>
          </div>
          <input
            type="text"
            className="input mono"
            value={rig.devicePattern}
            onChange={(e) => onUpdateRig({ devicePattern: e.target.value })}
          />
          <pre className="code-block" style={{ flex: 1, maxHeight: 195 }}>{apoScript}</pre>
        </div>
      </div>

      <div className="panel" style={{ padding: 16 }}>
        <div className="rack-label" style={{ marginBottom: 10 }}>
          <span>CS43198 数字滤波</span>
          <span className="tag">MOONDROP Link 硬件记忆</span>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 }}>
          {CS43198_FILTERS.map((f) => (
            <div key={f.id} className="stat-tile-inset" style={{ gap: 6 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                <span style={{ fontSize: 12.5, fontWeight: 700 }}>{f.cn}</span>
                <span className="tag" style={{ fontSize: 10 }}>{f.phase}</span>
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', lineHeight: 1.5 }}>{f.character}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
