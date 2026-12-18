import React, { useRef, useState } from 'react';
import {
  Disc3,
  FolderPlus,
  Headphones,
  ListMusic,
  Pause,
  Play,
  Radio,
  Repeat,
  SkipBack,
  SkipForward,
  Volume2,
  X
} from 'lucide-react';
import type { OutputDeviceOption } from '../dsp/audioEngine';
import type { OutputRouteMode, SystemMediaInfo, TrackItem } from '../types/audio';

interface TransportBarProps {
  routeMode: OutputRouteMode;
  apoReady: boolean;
  systemMedia: SystemMediaInfo;
  tracks: TrackItem[];
  currentTrack: TrackItem | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  loopA: number | null;
  loopB: number | null;
  volume: number; // 0..1
  outputDevices: OutputDeviceOption[];
  selectedSinkId: string;
  onMediaControl: (action: 'toggle' | 'play' | 'pause' | 'next' | 'prev') => void;
  onSwitchRoute: (mode: OutputRouteMode) => void;
  onAddFiles: (files: FileList | File[]) => void;
  onSelectTrack: (track: TrackItem) => void;
  onRemoveTrack: (id: string) => void;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (sec: number) => void;
  onCycleLoop: () => void;
  onVolumeChange: (v: number) => void;
  onSelectSink: (id: string) => void;
}

function fmtTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

function shortDeviceLabel(label: string): string {
  const m = label.match(/\(([^)]+)\)/);
  if (m && /moonriver|moondrop/i.test(m[1])) return m[1].replace(/^MOONDROP\s+/i, '');
  const clean = label.replace(/^Default\s*-\s*/i, '').replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)\s*$/i, '').trim();
  return clean.length > 20 ? `${clean.slice(0, 19)}…` : clean;
}

export const TransportBar: React.FC<TransportBarProps> = ({
  routeMode,
  apoReady,
  systemMedia,
  tracks,
  currentTrack,
  isPlaying,
  currentTime,
  duration,
  loopA,
  loopB,
  volume,
  outputDevices,
  selectedSinkId,
  onMediaControl,
  onSwitchRoute,
  onAddFiles,
  onSelectTrack,
  onRemoveTrack,
  onTogglePlay,
  onPrev,
  onNext,
  onSeek,
  onCycleLoop,
  onVolumeChange,
  onSelectSink
}) => {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [showList, setShowList] = useState(false);

  const loopLabel =
    loopA === null ? 'A-B 循环' : loopB === null ? `起点 ${fmtTime(loopA)}` : `${fmtTime(loopA)}–${fmtTime(loopB)}`;

  const loopLeftPct = loopA !== null && duration > 0 ? (loopA / duration) * 100 : 0;
  const loopWidthPct = loopA !== null && loopB !== null && duration > 0 ? ((loopB - loopA) / duration) * 100 : 0;

  if (routeMode === 'apo') {
    const extPlaying = systemMedia.active && systemMedia.status === 'Playing';
    return (
      <footer className="transport-bar" style={{ gridTemplateColumns: 'minmax(240px, 1.35fr) auto minmax(220px, 1fr)' }}>
        <div className="transport-track">
          <div className="track-art" style={{ color: extPlaying ? 'var(--signal)' : 'var(--optic)' }}>
            {extPlaying ? (
              <span className="eq-bars" aria-hidden="true"><span /><span /><span /></span>
            ) : (
              <Radio size={18} />
            )}
          </div>
          <div className="track-meta" style={{ flex: 1 }}>
            <div className="track-name" title={systemMedia.title || ''}>
              {systemMedia.active && systemMedia.title ? systemMedia.title : '在网页或音乐软件播放即可检测'}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 1 }}>
              <span className={`tag ${extPlaying ? 'signal' : 'optic'}`} style={{ fontSize: 10, padding: '0 6px' }}>
                {systemMedia.active ? systemMedia.appName : '全局监听'}
              </span>
              {systemMedia.artist && <span className="track-sub">{systemMedia.artist}</span>}
            </div>
          </div>
        </div>

        <div className="transport-btns">
          <button className="btn btn-ghost btn-icon" onClick={() => onMediaControl('prev')} disabled={!systemMedia.active} title="上一曲">
            <SkipBack size={15} />
          </button>
          <button className="play-btn" onClick={() => onMediaControl('toggle')} disabled={!systemMedia.active} title={extPlaying ? '暂停' : '播放'}>
            {extPlaying ? <Pause size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" style={{ marginLeft: 1 }} />}
          </button>
          <button className="btn btn-ghost btn-icon" onClick={() => onMediaControl('next')} disabled={!systemMedia.active} title="下一曲">
            <SkipForward size={15} />
          </button>
        </div>

        <div className="transport-right">
          <Headphones size={13} color="var(--text-primary)" style={{ flexShrink: 0 }} />
          <span className="mono" style={{ fontSize: 11.5, fontWeight: 600, whiteSpace: 'nowrap' }}>Moonriver2 Ti</span>
          <span className={`tag ${apoReady ? 'ok' : 'signal'}`}>{apoReady ? 'APO' : '待安装'}</span>
          <button className="btn btn-sm" onClick={() => onSwitchRoute('internal')}>内置曲</button>
        </div>
      </footer>
    );
  }

  return (
    <>
      {showList && (
        <div className="playlist-popover">
          <div className="panel-header" style={{ padding: '8px 12px' }}>
            <span className="panel-title">试听曲目 ({tracks.length})</span>
            <div style={{ display: 'flex', gap: 4 }}>
              <button className="btn btn-sm" onClick={() => fileRef.current?.click()}>
                <FolderPlus size={11} /> 添加
              </button>
              <button className="btn btn-ghost btn-icon" style={{ height: 24, width: 24 }} onClick={() => setShowList(false)}>
                <X size={13} />
              </button>
            </div>
          </div>
          <div style={{ overflowY: 'auto', padding: 6 }}>
            {tracks.length === 0 ? (
              <div style={{ padding: 20, textAlign: 'center', fontSize: 12, color: 'var(--text-secondary)' }}>
                暂无音轨
              </div>
            ) : (
              tracks.map((t) => {
                const active = currentTrack?.id === t.id;
                return (
                  <div
                    key={t.id}
                    onClick={() => {
                      onSelectTrack(t);
                      setShowList(false);
                    }}
                    title={t.license ? `${t.artist || ''} · ${t.license} (${t.source || ''})` : t.name}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      padding: '7px 9px',
                      borderRadius: 6,
                      cursor: 'pointer',
                      background: active ? 'var(--bg-panel-2)' : 'transparent',
                      fontWeight: active ? 600 : 400,
                      color: active ? 'var(--signal)' : 'var(--text-primary)'
                    }}
                  >
                    <span className={`tag ${active ? 'signal' : ''}`} style={{ fontSize: 10 }}>
                      {t.genre || t.ext.toUpperCase()}
                    </span>
                    <span style={{ flex: 1, fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {t.name}
                    </span>
                    {!t.builtin && (
                      <button
                        className="btn btn-ghost btn-icon"
                        style={{ height: 20, width: 20 }}
                        onClick={(e) => { e.stopPropagation(); onRemoveTrack(t.id); }}
                      >
                        <X size={11} />
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      <footer className="transport-bar">
        <input
          ref={fileRef}
          type="file"
          multiple
          accept="audio/*,.flac,.wav,.mp3,.m4a,.ogg,.opus,.aac"
          style={{ display: 'none' }}
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) {
              onAddFiles(e.target.files);
              e.target.value = '';
            }
          }}
        />

        <div className="transport-track">
          <div className="track-art" onClick={() => setShowList((v) => !v)} style={{ cursor: 'pointer' }} title="切换试听曲目">
            <Disc3 size={19} />
          </div>
          <div
            className="track-meta"
            style={{ flex: 1, cursor: 'pointer' }}
            onClick={() => setShowList((v) => !v)}
            title={currentTrack?.license ? `${currentTrack.artist} · ${currentTrack.license}` : '切换试听曲目'}
          >
            <div className="track-name">
              {currentTrack ? currentTrack.name : '选择曲目'}
            </div>
            {currentTrack && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginTop: 1 }}>
                {currentTrack.genre && <span className="tag" style={{ fontSize: 9.5, padding: '0 6px' }}>{currentTrack.genre}</span>}
                <span className="track-sub">{currentTrack.artist || currentTrack.ext.toUpperCase()}</span>
              </div>
            )}
          </div>
          <button className={`btn btn-sm btn-icon ${showList ? 'btn-optic-soft' : ''}`} onClick={() => setShowList((v) => !v)} title="曲目列表">
            <ListMusic size={13} />
          </button>
          <button className="btn btn-sm btn-icon btn-ghost" onClick={() => fileRef.current?.click()} title="添加本地音频">
            <FolderPlus size={13} />
          </button>
        </div>

        <div className="transport-center">
          <div className="transport-btns">
            <button className="btn btn-ghost btn-icon" onClick={onPrev} disabled={tracks.length < 2} title="上一曲">
              <SkipBack size={14} />
            </button>
            <button
              className="play-btn"
              onClick={() => (currentTrack ? onTogglePlay() : fileRef.current?.click())}
              title={isPlaying ? '暂停' : '播放'}
            >
              {isPlaying ? <Pause size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" style={{ marginLeft: 1 }} />}
            </button>
            <button className="btn btn-ghost btn-icon" onClick={onNext} disabled={tracks.length < 2} title="下一曲">
              <SkipForward size={14} />
            </button>
            <button
              className={`btn btn-sm ${loopA !== null ? 'btn-optic-soft' : 'btn-ghost'}`}
              style={{ marginLeft: 6, height: 23, fontSize: 10.5 }}
              onClick={onCycleLoop}
              disabled={!currentTrack}
              title="盲测神器：点击设 A 点，再点设 B 点循环副歌，第三次取消"
            >
              <Repeat size={11} /> {loopLabel}
            </button>
          </div>
          <div className="seek-row">
            <span>{fmtTime(currentTime)}</span>
            <div className="seek-track-wrap">
              {loopWidthPct > 0.5 && (
                <div className="seek-loop-band" style={{ left: `${loopLeftPct}%`, width: `${loopWidthPct}%` }} />
              )}
              <input
                type="range"
                className="slider"
                min={0}
                max={Math.max(1, duration)}
                step={0.05}
                value={Math.min(currentTime, Math.max(1, duration))}
                disabled={!currentTrack}
                onChange={(e) => onSeek(Number(e.target.value))}
              />
            </div>
            <span>{fmtTime(duration)}</span>
          </div>
        </div>

        <div className="transport-right">
          <Headphones size={13} color="var(--text-primary)" style={{ flexShrink: 0 }} />
          <select
            className="select"
            style={{ width: 146, height: 26, fontSize: 11 }}
            value={selectedSinkId}
            onChange={(e) => onSelectSink(e.target.value)}
            title="选择内置播放器输出设备"
          >
            {outputDevices.length === 0 && <option value="default">系统默认输出</option>}
            {outputDevices.map((d) => (
              <option key={d.deviceId} value={d.deviceId} title={d.label}>
                {d.isMoonriver ? '★ ' : ''}{shortDeviceLabel(d.label)}
              </option>
            ))}
          </select>
          <Volume2 size={14} color="var(--text-secondary)" style={{ flexShrink: 0 }} />
          <div style={{ width: 74 }}>
            <input
              type="range"
              className="slider"
              min={0}
              max={1}
              step={0.01}
              value={volume}
              onChange={(e) => onVolumeChange(Number(e.target.value))}
              title={`应用内音量：${Math.round(volume * 100)}%`}
            />
          </div>
          <span className="mono" style={{ fontSize: 10.5, color: 'var(--text-muted)', width: 28, textAlign: 'right' }}>
            {Math.round(volume * 100)}%
          </span>
        </div>
      </footer>
    </>
  );
};
