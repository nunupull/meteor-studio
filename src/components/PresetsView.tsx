import React, { useMemo, useState } from 'react';
import { Check, Download, FileUp, Save, Sparkles, Trash2 } from 'lucide-react';
import {
  buildEffectiveBands,
  computeBandsResponseDb,
  computeEffectivePreampDb,
  formatEqualizerApo,
  formatPowerampJson,
  formatWaveletGraphicEq
} from '../dsp/biquad';
import { saveTextFile } from '../bridge/native';
import type { DspChain, Preset } from '../types/audio';

interface PresetsViewProps {
  presets: Preset[];
  activePresetId: string | null;
  currentChain: DspChain;
  devicePattern: string;
  onLoadPreset: (preset: Preset, toSlot?: 'current' | 'B') => void;
  onDeletePreset: (id: string) => void;
  onSaveCurrent: () => void;
  onImportEq: () => void;
  onNotify: (msg: string, kind?: 'ok' | 'warn' | 'danger') => void;
}

const MINI_FREQS = Array.from({ length: 64 }, (_, i) => 20 * Math.pow(1000, i / 63));

const MiniCurve: React.FC<{ chain: DspChain; accent: string }> = ({ chain, accent }) => {
  const path = useMemo(() => {
    const bands = buildEffectiveBands(chain, 72);
    const resp = computeBandsResponseDb(bands, MINI_FREQS, 96000);
    const w = 240;
    const h = 44;
    return resp
      .map((db, i) => {
        const x = (i / (resp.length - 1)) * w;
        const y = h / 2 - Math.max(-9, Math.min(9, db)) * (h / 20);
        return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  }, [chain]);

  return (
    <svg viewBox="0 0 240 44" style={{ width: '100%', height: 42, background: 'var(--bg-optic)', borderRadius: 6, border: '1px solid var(--line-subtle)' }}>
      <line x1="0" y1="22" x2="240" y2="22" stroke="rgba(17,20,26,0.16)" strokeDasharray="3 3" strokeWidth="1" />
      <path d={path} fill="none" stroke={accent} strokeWidth="2" />
    </svg>
  );
};

export const PresetsView: React.FC<PresetsViewProps> = ({
  presets,
  activePresetId,
  currentChain,
  devicePattern,
  onLoadPreset,
  onDeletePreset,
  onSaveCurrent,
  onImportEq,
  onNotify
}) => {
  const [filter, setFilter] = useState<'all' | 'autoeq' | 'musical' | 'custom'>('all');

  const visible = useMemo(() => {
    if (filter === 'all') return presets;
    if (filter === 'custom') return presets.filter((p) => p.category === 'custom' || p.category === 'discovery');
    return presets.filter((p) => p.category === filter || (filter === 'musical' && p.category === 'reference'));
  }, [presets, filter]);

  const exportPreset = async (preset: Preset, fmt: 'apo' | 'wavelet' | 'poweramp') => {
    const safe = preset.name.replace(/[\\/:*?"<>|]/g, '_');
    if (fmt === 'apo') {
      const txt = formatEqualizerApo(preset.chain, { devicePattern, profileName: preset.name });
      const r = await saveTextFile(`${safe}_EqualizerAPO.txt`, txt, 'Equalizer APO', 'txt');
      if (r.ok) onNotify(`已导出 ${preset.name}_EqualizerAPO.txt`, 'ok');
    } else if (fmt === 'wavelet') {
      const txt = formatWaveletGraphicEq(preset.chain);
      const r = await saveTextFile(`${safe}_Wavelet.txt`, txt, 'Wavelet GraphicEQ', 'txt');
      if (r.ok) onNotify(`已导出 ${preset.name}_Wavelet.txt`, 'ok');
    } else {
      const txt = formatPowerampJson(preset.chain, preset.name);
      const r = await saveTextFile(`${safe}_PowerampEQ.json`, txt, 'Poweramp JSON', 'json');
      if (r.ok) onNotify(`已导出 ${preset.name}_PowerampEQ.json`, 'ok');
    }
  };

  return (
    <div className="scroll-view">
      <div className="hero-header">
        <div className="eq-toolbar-group">
          <h2 className="hero-title">预设方案库</h2>
          <div className="seg" style={{ marginLeft: 8 }}>
            <button className={`seg-btn ${filter === 'all' ? 'active-ink' : ''}`} onClick={() => setFilter('all')}>全部 {presets.length}</button>
            <button className={`seg-btn ${filter === 'musical' ? 'active-ink' : ''}`} onClick={() => setFilter('musical')}>音乐味</button>
            <button className={`seg-btn ${filter === 'autoeq' ? 'active-optic' : ''}`} onClick={() => setFilter('autoeq')}>AutoEq</button>
            <button className={`seg-btn ${filter === 'custom' ? 'active-ink' : ''}`} onClick={() => setFilter('custom')}>
              我的 {presets.filter((p) => p.category === 'custom' || p.category === 'discovery').length}
            </button>
          </div>
        </div>
        <div className="eq-toolbar-group">
          <button
            className="btn btn-sm"
            onClick={() => exportPreset({ id: 'cur', name: 'Meteor_Current', subtitle: '', category: 'custom', tags: [], description: '', chain: currentChain }, 'apo')}
          >
            APO
          </button>
          <button
            className="btn btn-sm"
            onClick={() => exportPreset({ id: 'cur', name: 'Meteor_Current', subtitle: '', category: 'custom', tags: [], description: '', chain: currentChain }, 'poweramp')}
          >
            Poweramp
          </button>
          <button
            className="btn btn-sm"
            onClick={() => exportPreset({ id: 'cur', name: 'Meteor_Current', subtitle: '', category: 'custom', tags: [], description: '', chain: currentChain }, 'wavelet')}
          >
            Wavelet
          </button>
          <button className="btn" onClick={onImportEq}>
            <FileUp size={13} /> 导入
          </button>
          <button className="btn btn-primary" onClick={onSaveCurrent}>
            <Save size={13} /> 保存当前
          </button>
        </div>
      </div>

      <div className="preset-grid">
        {visible.map((p) => {
          const isCur = p.id === activePresetId;
          const isUser = p.category === 'custom' || p.category === 'discovery';
          const accent = p.category === 'autoeq' ? '#1c58d0' : p.category === 'discovery' ? '#cf4223' : '#14171c';
          const pre = computeEffectivePreampDb(p.chain, 96000, 72);
          return (
            <div key={p.id} className={`panel preset-card ${isCur ? 'current' : ''}`} title={p.description}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <div style={{ fontSize: 13.5, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                  {p.category === 'discovery' && <Sparkles size={13} color="var(--signal)" />}
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.name}</span>
                </div>
                {isCur ? (
                  <span className="tag ink" style={{ flexShrink: 0 }}>
                    <Check size={10} style={{ marginRight: 2 }} /> 当前
                  </span>
                ) : (
                  <span className="mono" style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-secondary)', flexShrink: 0 }}>
                    {pre.toFixed(1)} dB
                  </span>
                )}
              </div>

              <MiniCurve chain={p.chain} accent={accent} />

              {p.scores && (
                <div className="tone-bars">
                  {([
                    ['低', p.scores.bass],
                    ['中', p.scores.mid],
                    ['高', p.scores.treble],
                    ['场', p.scores.stage]
                  ] as const).map(([lbl, val]) => (
                    <div key={lbl} className="tone-bar-col">
                      <span>{lbl}</span>
                      <div className="tone-pips">
                        {[1, 2, 3, 4, 5].map((n) => (
                          <span key={n} className={`tone-pip ${n <= val ? `on ${p.category === 'autoeq' ? 'optic' : ''}` : ''}`} />
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, alignItems: 'center' }}>
                {p.tags.slice(0, 3).map((t) => (
                  <span key={t} className={`tag ${p.category === 'autoeq' ? 'optic' : ''}`}>{t}</span>
                ))}
                {p.chain.crossfeed !== 'off' && <span className="tag signal">BS2B</span>}
                {p.chain.warmth > 0 && <span className="tag">谐波 {p.chain.warmth}%</span>}
              </div>

              <div style={{ display: 'flex', gap: 6, marginTop: 'auto', paddingTop: 8, borderTop: '1px solid var(--line-subtle)' }}>
                <button className={`btn btn-sm ${isCur ? '' : 'btn-primary'}`} style={{ flex: 1 }} onClick={() => onLoadPreset(p, 'current')}>
                  加载
                </button>
                <button className="btn btn-sm" onClick={() => onLoadPreset(p, 'B')}>
                  载入 B
                </button>
                <button className="btn btn-sm btn-icon" onClick={() => exportPreset(p, 'apo')} title="导出 APO">
                  <Download size={12} />
                </button>
                {isUser && (
                  <button className="btn btn-sm btn-icon btn-danger" onClick={() => onDeletePreset(p.id)} title="删除">
                    <Trash2 size={12} />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
