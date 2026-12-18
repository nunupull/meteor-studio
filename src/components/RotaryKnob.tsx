import React, { useId, useRef } from 'react';
import { clamp } from '../dsp/biquad';

interface RotaryKnobProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  defaultValue?: number;
  bipolar?: boolean;
  accent?: 'signal' | 'optic' | 'ink';
  formatValue: (v: number) => string;
  onChange: (v: number) => void;
  size?: number;
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function describeArc(cx: number, cy: number, r: number, startAngle: number, endAngle: number) {
  const s = Math.min(startAngle, endAngle);
  const e = Math.max(startAngle, endAngle);
  if (e - s < 0.5) return '';
  const start = polarToCartesian(cx, cy, r, e);
  const end = polarToCartesian(cx, cy, r, s);
  const largeArc = e - s <= 180 ? '0' : '1';
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArc} 0 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

export const RotaryKnob: React.FC<RotaryKnobProps> = ({
  label,
  value,
  min,
  max,
  step = 0.1,
  defaultValue = 0,
  bipolar = false,
  accent = 'ink',
  formatValue,
  onChange,
  size = 58
}) => {
  const uid = useId().replace(/:/g, '');
  const dragRef = useRef<{ startY: number; startVal: number } | null>(null);
  const norm = clamp((value - min) / (max - min), 0, 1);
  const startDeg = -135;
  const sweepDeg = 270;
  const angle = startDeg + norm * sweepDeg;
  const zeroNorm = clamp((0 - min) / (max - min), 0, 1);
  const zeroAngle = startDeg + zeroNorm * sweepDeg;

  const cx = size / 2;
  const cy = size / 2;
  const trackR = size * 0.41;
  const bodyR = size * 0.31;
  const arcColor = accent === 'optic' ? '#1c58d0' : accent === 'signal' ? '#cf4223' : '#171a20';
  const ptrColor = Math.abs(value - defaultValue) > 1e-3 ? (accent === 'optic' ? '#1c58d0' : '#cf4223') : '#171a20';

  const commit = (raw: number) => {
    const snapped = Math.round(raw / step) * step;
    onChange(Number(clamp(snapped, min, max).toFixed(3)));
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { startY: e.clientY, startVal: value };
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    const dy = dragRef.current.startY - e.clientY;
    const sensitivity = e.shiftKey ? 420 : 150;
    const delta = (dy / sensitivity) * (max - min);
    commit(dragRef.current.startVal + delta);
  };

  const onPointerUp = () => {
    dragRef.current = null;
  };

  const onWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const dir = e.deltaY < 0 ? 1 : -1;
    const mult = e.shiftKey ? 1 : Math.max(1, Math.round((max - min) / step / 40));
    commit(value + dir * step * mult);
  };

  const ptrOuter = polarToCartesian(cx, cy, bodyR - 2.5, angle);
  const ptrInner = polarToCartesian(cx, cy, bodyR - 9.5, angle);

  return (
    <div
      className="knob-wrap"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onWheel={onWheel}
      onDoubleClick={() => commit(defaultValue)}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <defs>
          <radialGradient id={`kb-${uid}`} cx="35%" cy="28%" r="72%">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="68%" stopColor="#dfe3e9" />
            <stop offset="100%" stopColor="#c5cbd4" />
          </radialGradient>
          <filter id={`ks-${uid}`} x="-20%" y="-20%" width="140%" height="150%">
            <feDropShadow dx="0" dy="1.5" stdDeviation="1.6" floodColor="#11141a" floodOpacity="0.22" />
          </filter>
        </defs>
        <path
          d={describeArc(cx, cy, trackR, startDeg, startDeg + sweepDeg)}
          fill="none"
          stroke="#cfd4dc"
          strokeWidth={2.6}
          strokeLinecap="round"
        />
        <path
          d={describeArc(cx, cy, trackR, bipolar ? zeroAngle : startDeg, angle)}
          fill="none"
          stroke={arcColor}
          strokeWidth={2.6}
          strokeLinecap="round"
        />
        {bipolar && <circle cx={cx} cy={cy - trackR - 3.8} r={1.2} fill="#5d6675" />}
        <circle
          className="knob-cap"
          cx={cx}
          cy={cy}
          r={bodyR}
          fill={`url(#kb-${uid})`}
          stroke="rgba(17,20,26,0.22)"
          strokeWidth={1}
          filter={`url(#ks-${uid})`}
        />
        <line
          x1={ptrInner.x}
          y1={ptrInner.y}
          x2={ptrOuter.x}
          y2={ptrOuter.y}
          stroke={ptrColor}
          strokeWidth={2.2}
          strokeLinecap="round"
        />
      </svg>
      <span className="knob-val">{formatValue(value)}</span>
      <span className="knob-title">{label}</span>
    </div>
  );
};
