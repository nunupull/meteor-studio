import type { DiscoveryResult, DspChain, EqBand, Preset } from '../types/audio';

function makeBand(id: string, type: EqBand['type'], freq: number, gain: number, q: number, label?: string): EqBand {
  return { id, enabled: true, type, freq, gain, q, label };
}

export function createFlatChain(): DspChain {
  return {
    bands: [
      makeBand('b1', 'LSC', 85, 0, 0.71, '次低频 13mm DD'),
      makeBand('b2', 'PK', 210, 0, 1.0, '中低频暖度'),
      makeBand('b3', 'PK', 1400, 0, 1.8, '中频密度'),
      makeBand('b4', 'PK', 3000, 0, 1.6, '耳廓/人声'),
      makeBand('b5', 'PK', 6000, 0, 1.4, '齿音/下高频'),
      makeBand('b6', 'HSC', 10500, 0, 0.71, '极高频 4×平板')
    ],
    preampDb: -1.5,
    autoPreamp: true,
    limiterGuard: true,
    crossfeed: 'off',
    warmth: 0,
    loudness: 0,
    subBassDb: 0,
    tiltDb: 0
  };
}

export const BUILTIN_PRESETS: Preset[] = [
  {
    id: 'meteor-stock',
    name: 'Meteor 原厂参考',
    subtitle: 'Stock 0 dB · 水月雨默认调音',
    category: 'reference',
    tags: ['基准', '中性', '零染色'],
    description: '完全透明的零增益参考曲线（已预留 6 段常用频点方便直接拖拽微调）。用来作为盲测 A/B 的绝对参照。',
    chain: createFlatChain(),
    scores: { bass: 3, mid: 4, treble: 4, stage: 3 }
  },
  {
    id: 'autoeq-sr-stock',
    name: 'AutoEq · Super Review',
    subtitle: '标准耳塞套 · 10 段精确校准',
    category: 'autoeq',
    tags: ['AutoEq', '711 实测', '标准套'],
    source: 'jaakkopasanen/AutoEq (Super Review)',
    description: '基于 Super Review 实测 711 曲线自动计算的 10 段参量均衡，向 AutoEq In-Ear 参考目标精准对齐：抚平 1.36 kHz 轻微凸起，补回 6.2 kHz 下高频清晰度。',
    chain: {
      bands: [
        makeBand('sr1', 'LSC', 105, -2.8, 0.7, '低频架校准'),
        makeBand('sr2', 'PK', 64, 3.0, 0.69, '低频核心支撑'),
        makeBand('sr3', 'PK', 180, -1.7, 0.91, '中低频去浑浊'),
        makeBand('sr4', 'PK', 769, 0.5, 2.65),
        makeBand('sr5', 'PK', 1364, -1.8, 2.91, '收敛 1.4k 凸起'),
        makeBand('sr6', 'PK', 2284, 0.4, 3.92),
        makeBand('sr7', 'PK', 2921, -0.6, 3.85),
        makeBand('sr8', 'PK', 6258, 2.1, 0.83, '下高频明亮度'),
        makeBand('sr9', 'PK', 8951, 1.0, 5.97),
        makeBand('sr10', 'HSC', 10000, -1.3, 0.7, '极高频顺滑')
      ],
      preampDb: -2.0,
      autoPreamp: true,
      limiterGuard: true,
      crossfeed: 'off',
      warmth: 0,
      loudness: 0,
      subBassDb: 0,
      tiltDb: 0
    },
    scores: { bass: 3, mid: 5, treble: 4, stage: 4 }
  },
  {
    id: 'autoeq-jaytiss',
    name: 'AutoEq · Jaytiss',
    subtitle: '标准耳塞套 · 低频更饱满',
    category: 'autoeq',
    tags: ['AutoEq', '711 实测', '均衡'],
    source: 'jaakkopasanen/AutoEq (Jaytiss)',
    description: '基于 Jaytiss 实测 711 曲线生成的 10 段参量均衡。相比 Super Review 版本在 105 Hz 以下保留更多低频能量，并提亮 5 kHz 与 8.8 kHz 解析感。',
    chain: {
      bands: [
        makeBand('jt1', 'PK', 35, -0.3, 1.78),
        makeBand('jt2', 'PK', 69, 0.3, 1.96),
        makeBand('jt3', 'LSC', 105, 1.7, 0.7, '低频量感补强'),
        makeBand('jt4', 'PK', 208, -1.2, 1.06),
        makeBand('jt5', 'PK', 795, 0.4, 2.46),
        makeBand('jt6', 'PK', 1483, -2.1, 1.31, '收敛 1.5k 凸起'),
        makeBand('jt7', 'PK', 2852, -0.7, 3.9),
        makeBand('jt8', 'PK', 4980, 3.1, 2.1, '补齐 5k 结像'),
        makeBand('jt9', 'PK', 8825, 3.2, 1.56, '高频延伸'),
        makeBand('jt10', 'HSC', 10000, -1.2, 0.7)
      ],
      preampDb: -3.4,
      autoPreamp: true,
      limiterGuard: true,
      crossfeed: 'off',
      warmth: 0,
      loudness: 0,
      subBassDb: 0,
      tiltDb: 0
    },
    scores: { bass: 4, mid: 4, treble: 5, stage: 4 }
  },
  {
    id: 'autoeq-sr-wide',
    name: 'AutoEq · 宽口径耳塞套',
    subtitle: 'Super Review Wide Bore 校准',
    category: 'autoeq',
    tags: ['AutoEq', '宽口径套', '清泉套'],
    source: 'jaakkopasanen/AutoEq (Super Review)',
    description: '如果你给流星换了水月雨清泉套或其他宽口径硅胶套，高频衰减形态会略有变化，这套 10 段方案专门对应宽口径实测。',
    chain: {
      bands: [
        makeBand('wb1', 'PK', 66, 3.1, 0.73),
        makeBand('wb2', 'LSC', 105, -2.7, 0.7),
        makeBand('wb3', 'PK', 185, -1.9, 0.63),
        makeBand('wb4', 'PK', 807, 0.4, 2.98),
        makeBand('wb5', 'PK', 1388, -2.2, 2.06),
        makeBand('wb6', 'PK', 3035, -0.9, 3.61),
        makeBand('wb7', 'PK', 5020, 0.7, 2.35),
        makeBand('wb8', 'PK', 7027, -1.6, 5.95),
        makeBand('wb9', 'PK', 7175, 3.4, 0.64),
        makeBand('wb10', 'HSC', 10000, 1.6, 0.7)
      ],
      preampDb: -3.6,
      autoPreamp: true,
      limiterGuard: true,
      crossfeed: 'off',
      warmth: 0,
      loudness: 0,
      subBassDb: 0,
      tiltDb: 0
    },
    scores: { bass: 3, mid: 4, treble: 5, stage: 5 }
  },
  {
    id: 'sony-mellow-vocal',
    name: 'Sony 醇厚人声 · Meteor 高清版',
    subtitle: '实测拆解 Mellow + Vocal · 保留平板解析',
    category: 'musical',
    tags: ['Sony 醇厚', '人声', '久听不累'],
    source: '基于 Super Review 同台 711 实测 WF-1000XM4 (Mellow/Vocal) & XM5 差值拆解',
    description: '结合索尼官方 Mellow（240 Hz 醇厚胸腔）与 Vocal（轻收 65 Hz 防遮蔽、托起 420/920 Hz 人声核心）的实测传递函数，同时补偿了 Meteor 相对索尼更清亮的 1.4–3 kHz，并保留了 4 颗微型平板的细腻泛音，醇润但不发闷。',
    chain: {
      bands: [
        makeBand('smv1', 'LSC', 65, -1.4, 0.7, 'Vocal 轻收极低频'),
        makeBand('smv2', 'PK', 240, 2.6, 0.7, 'Mellow 胸腔醇厚'),
        makeBand('smv3', 'PK', 420, 1.8, 1.3, '人声基频实体感'),
        makeBand('smv4', 'PK', 920, 0.9, 1.4, '核心嗓音结像'),
        makeBand('smv5', 'PK', 1450, -1.8, 1.8, '柔化 Meteor 1.4k'),
        makeBand('smv6', 'PK', 2950, -2.4, 1.1, '放松耳廓锋芒'),
        makeBand('smv7', 'PK', 7000, -2.2, 1.8, '精准丝滑抑齿音'),
        makeBand('smv8', 'HSC', 11500, -1.2, 0.7, '保留微空气感')
      ],
      preampDb: -5.2,
      autoPreamp: true,
      limiterGuard: true,
      crossfeed: 'off',
      warmth: 18,
      loudness: 0,
      subBassDb: 0,
      tiltDb: 0
    },
    scores: { bass: 3, mid: 5, treble: 3, stage: 4 }
  },
  {
    id: 'sony-mellow-pure',
    name: 'Sony 醇厚 · 原汁复刻 (Mellow)',
    subtitle: '同台 711 实测 · 温暖丝绒感',
    category: 'musical',
    tags: ['Sony 醇厚', '厚暖', '零齿音'],
    source: '基于 Super Review 同台 711 实测 WF-1000XM4 (Mellow − EQ off) 逆向拟合',
    description: '还原索尼官方 Mellow 预设的经典“暗暖琥珀”声底：大幅抬升 180–420 Hz 温暖厚度、保持极低频饱满，同时压低 3 kHz 侵略感与 6.5 kHz 齿音峰，适合高音尖锐的 Live 现场与老歌深夜聆听。',
    chain: {
      bands: [
        makeBand('smp1', 'PK', 210, 3.8, 0.65, '180–350 Hz 宽拱暖厚'),
        makeBand('smp2', 'PK', 420, 1.4, 1.1, '中低频衔接'),
        makeBand('smp3', 'PK', 1450, -1.6, 1.8, '对齐索尼中频'),
        makeBand('smp4', 'PK', 3000, -2.8, 1.05, '松弛耳廓增益'),
        makeBand('smp5', 'PK', 6500, -3.8, 1.2, '6.3k 丝绒抑齿音'),
        makeBand('smp6', 'HSC', 11000, -1.8, 0.7, '柔和极高频滚降')
      ],
      preampDb: -6.2,
      autoPreamp: true,
      limiterGuard: true,
      crossfeed: 'off',
      warmth: 22,
      loudness: 0,
      subBassDb: 0,
      tiltDb: 0
    },
    scores: { bass: 4, mid: 5, treble: 2, stage: 3 }
  },
  {
    id: 'meteor-refined',
    name: '流星精修 · 丝滑参考',
    subtitle: 'Gentle VDSF · 保留原味微雕',
    category: 'musical',
    tags: ['推荐起手', '杂食', '久听不累'],
    description: '不做大刀阔斧的改头换面，仅针对流星双源实测的共同特征做轻度精修：柔化 1.4 kHz 轻微鼻音倾向、填补 5.5 kHz 略凹处、让 13 mm 动圈更有弹性。',
    chain: {
      bands: [
        makeBand('mr1', 'LSC', 72, 1.2, 0.71, '次低频弹性'),
        makeBand('mr2', 'PK', 200, -0.8, 1.1, '中低频干净度'),
        makeBand('mr3', 'PK', 1420, -1.4, 2.0, '自然人声胸腔'),
        makeBand('mr4', 'PK', 5600, 1.6, 1.4, '平板衔接顺滑'),
        makeBand('mr5', 'HSC', 11500, 0.8, 0.71, '微空气感')
      ],
      preampDb: -2.0,
      autoPreamp: true,
      limiterGuard: true,
      crossfeed: 'off',
      warmth: 0,
      loudness: 0,
      subBassDb: 0,
      tiltDb: 0
    },
    scores: { bass: 4, mid: 5, treble: 4, stage: 4 }
  },
  {
    id: 'sub-bass-unlock',
    name: '13mm 动圈解封 · 深潜',
    subtitle: 'Sub-Bass Authority · 流行/电音/ACG',
    category: 'musical',
    tags: ['流行', '电音', '嘻哈', '低频'],
    description: '充分发挥流星那颗 13 mm N52 超大低音动圈的物理潜能：在 75 Hz 以下干净拉升下潜与氛围冲击力，同时在 230 Hz 小幅挖空确保双动铁人声依然清澈不发闷。',
    chain: {
      bands: [
        makeBand('sb1', 'LSC', 76, 4.2, 0.68, '13mm 动圈下潜'),
        makeBand('sb2', 'PK', 52, 1.2, 1.1, '底鼓锤击感'),
        makeBand('sb3', 'PK', 230, -1.4, 1.2, '隔离中频防浑浊'),
        makeBand('sb4', 'PK', 1400, -1.0, 2.0),
        makeBand('sb5', 'PK', 5500, 1.2, 1.5, '镲片瞬态'),
        makeBand('sb6', 'HSC', 12000, 1.0, 0.71, '泛音空气感')
      ],
      preampDb: -5.5,
      autoPreamp: true,
      limiterGuard: true,
      crossfeed: 'off',
      warmth: 12,
      loudness: 0,
      subBassDb: 0,
      tiltDb: 0
    },
    scores: { bass: 5, mid: 4, treble: 4, stage: 4 }
  },
  {
    id: 'warm-analog',
    name: '暖声模拟 · 胆味润色',
    subtitle: 'Warm Analog · 爵士/男声/民谣',
    category: 'musical',
    tags: ['男声', '爵士', '民谣', '耐听'],
    description: '为偏中性冷静的流星注入松弛温暖的音乐味：轻度增厚 150–260 Hz 大提琴与男声磁性，柔化 4.5–8 kHz 锋芒，叠加 32% 偶次谐波润色（内部引擎生效）与轻微近场声场。',
    chain: {
      bands: [
        makeBand('wa1', 'LSC', 110, 2.0, 0.65, '暖厚底盘'),
        makeBand('wa2', 'PK', 220, 1.5, 0.9, '男声/大提琴厚度'),
        makeBand('wa3', 'PK', 1450, -1.2, 1.8),
        makeBand('wa4', 'PK', 3200, -1.0, 1.4, '放松耳廓压力'),
        makeBand('wa5', 'HSC', 8500, -1.8, 0.65, '丝绒感高频')
      ],
      preampDb: -3.2,
      autoPreamp: true,
      limiterGuard: true,
      crossfeed: 'subtle',
      warmth: 32,
      loudness: 0,
      subBassDb: 0,
      tiltDb: -0.3
    },
    scores: { bass: 4, mid: 5, treble: 3, stage: 4 }
  },
  {
    id: 'intimate-vocal',
    name: '贴耳女毒 · 清甜人声',
    subtitle: 'Intimate Vocal · 华语/J-Pop/女声',
    category: 'musical',
    tags: ['女声', 'J-Pop', '华语流行', 'ACG'],
    description: '精雕细琢的人声特化方案：收紧低频让伴奏退后半步，温柔托起 2.4–3.6 kHz 嗓音质感与口型，精准压低 6.8 kHz 齿音带，再给 4 颗平板加一缕 12.5 kHz 仙气光泽。',
    chain: {
      bands: [
        makeBand('iv1', 'LSC', 95, -0.8, 0.71, '低频收紧'),
        makeBand('iv2', 'PK', 250, -1.1, 1.1, '背景清澈'),
        makeBand('iv3', 'PK', 1350, -1.2, 2.2, '去喉音杂味'),
        makeBand('iv4', 'PK', 2800, 1.8, 1.35, '人声贴耳光泽'),
        makeBand('iv5', 'PK', 6800, -1.4, 3.2, '丝滑抑齿音'),
        makeBand('iv6', 'HSC', 12500, 1.8, 0.7, '极高频仙气')
      ],
      preampDb: -2.4,
      autoPreamp: true,
      limiterGuard: true,
      crossfeed: 'off',
      warmth: 10,
      loudness: 0,
      subBassDb: 0,
      tiltDb: 0.2
    },
    scores: { bass: 2, mid: 5, treble: 5, stage: 4 }
  },
  {
    id: 'air-stage',
    name: '交响厅堂 · 阔景空气',
    subtitle: 'Air & Stage · 古典/OST/器乐',
    category: 'musical',
    tags: ['古典', 'OST', '器乐', '大声场'],
    description: '借助 Jan Meier 自然交叉馈送消除入耳式“头中效应”，搭配 4 颗微型平板的 9–15 kHz 泛音延伸与克制精准的低频，还原音乐厅第 10 排的纵深与结像。',
    chain: {
      bands: [
        makeBand('as1', 'LSC', 65, 1.5, 0.71, '定音鼓极低频'),
        makeBand('as2', 'PK', 175, -1.5, 0.9, '厅堂不浑浊'),
        makeBand('as3', 'PK', 1400, -1.5, 2.0, '弦乐松弛'),
        makeBand('as4', 'PK', 5800, 1.4, 1.3, '松香味/定位'),
        makeBand('as5', 'HSC', 10800, 2.4, 0.68, '空间残响空气感')
      ],
      preampDb: -3.2,
      autoPreamp: true,
      limiterGuard: true,
      crossfeed: 'meier',
      warmth: 0,
      loudness: 0,
      subBassDb: 0,
      tiltDb: 0.1
    },
    scores: { bass: 3, mid: 4, treble: 5, stage: 5 }
  },
  {
    id: 'late-night',
    name: '深夜私享 · 小音量等响度',
    subtitle: 'Late Night · 55–65 dB SPL 专属',
    category: 'musical',
    tags: ['夜听', '护耳', '小音量', '学习'],
    description: '依据 ISO-226 人耳等响度曲线：在很低音量下人耳对低频和极高频敏感度大幅下降。开启后即使把音量开得很小，依然丰满立体、不干瘪。',
    chain: {
      bands: [
        makeBand('ln1', 'PK', 1400, -1.2, 2.0),
        makeBand('ln2', 'PK', 3200, -0.8, 1.6, '柔和防疲劳'),
        makeBand('ln3', 'PK', 5800, 0.8, 1.4)
      ],
      preampDb: -5.0,
      autoPreamp: true,
      limiterGuard: true,
      crossfeed: 'subtle',
      warmth: 18,
      loudness: 78,
      subBassDb: 0,
      tiltDb: -0.2
    },
    scores: { bass: 4, mid: 4, treble: 4, stage: 4 }
  }
];

export const CS43198_FILTERS = [
  {
    id: 'fast-ll',
    name: 'Fast Roll-Off Low-Latency',
    cn: '快速滚降 · 低延迟',
    phase: '最小相位',
    character: '瞬态利落、低频打击感紧凑、前振铃极低，适合流行/摇滚/电音与日常杂食。'
  },
  {
    id: 'fast-pc',
    name: 'Fast Roll-Off Phase-Compensated',
    cn: '快速滚降 · 相位补偿',
    phase: '近似线性相位',
    character: '全频段群延迟最一致、结像最端正精准，适合古典/原声录音与监听参考。'
  },
  {
    id: 'slow-ll',
    name: 'Slow Roll-Off Low-Latency',
    cn: '慢速滚降 · 低延迟',
    phase: '最小相位',
    character: '听感更松弛自然，极高频（>18 kHz）略有柔和衰减，适合人声与爵士。'
  },
  {
    id: 'slow-pc',
    name: 'Slow Roll-Off Phase-Compensated',
    cn: '慢速滚降 · 相位补偿',
    phase: '近似线性相位',
    character: '兼顾线性相位与自然余韵，在 4 颗平板高音上能带来更顺滑的弦乐质感。'
  },
  {
    id: 'nos',
    name: 'Non-Oversampling (NOS)',
    cn: '无过采样直出',
    phase: '零数字振铃',
    character: '完全关闭数字插值滤波，中频温润鲜活（44.1/48 kHz 下 20 kHz 会有约 −3 dB 滚降，听高采样率 96/192 kHz 更佳）。'
  }
];

export interface BlindStepDef {
  id: 'subBass' | 'warmth' | 'vocal' | 'treble' | 'stage';
  index: number;
  title: string;
  subtitle: string;
  driverHint: string;
  listenFor: string;
  leftLabel: string;
  rightLabel: string;
  buildPair: (base: DspChain, round: 0 | 1, lean: number) => { low: DspChain; high: DspChain; lowVal: number; highVal: number };
}

function addTempBand(chain: DspChain, band: EqBand): DspChain {
  return {
    ...chain,
    bands: [...chain.bands.map((b) => ({ ...b })), band]
  };
}

export const BLIND_DIMENSIONS: BlindStepDef[] = [
  {
    id: 'subBass',
    index: 1,
    title: '次低频下潜与量感',
    subtitle: 'Sub-Bass · 20–85 Hz',
    driverHint: '测试流星 13 mm 动圈单元',
    listenFor: '重点听底鼓（Kick）、贝斯最低音与整首歌的“下盘氛围感”：哪一个更让你觉得扎实过瘾而不轰头？',
    leftLabel: '清爽克制',
    rightLabel: '深潜澎湃',
    buildPair: (base, round, lean) => {
      const [lv, hv] = round === 0 ? [-0.8, 1.0] : lean >= 0 ? [0.35, 1.0] : [-1.0, -0.2];
      return {
        lowVal: lv,
        highVal: hv,
        low: addTempBand(base, makeBand('__d_sub', 'LSC', 95, +(lv * 5.0).toFixed(1), 0.7)),
        high: addTempBand(base, makeBand('__d_sub', 'LSC', 95, +(hv * 5.0).toFixed(1), 0.7))
      };
    }
  },
  {
    id: 'warmth',
    index: 2,
    title: '中低频厚度与暖度',
    subtitle: 'Warmth / Body · 140–280 Hz',
    driverHint: '测试动圈与双动铁衔接区',
    listenFor: '重点听男声胸腔共鸣、木吉他箱体与钢琴左手：哪一个更像“松弛饱满”而非“发闷”或“偏薄”？',
    leftLabel: '通透线条',
    rightLabel: '温润厚实',
    buildPair: (base, round, lean) => {
      const [lv, hv] = round === 0 ? [-0.85, 0.9] : lean >= 0 ? [0.2, 1.0] : [-1.0, -0.2];
      return {
        lowVal: lv,
        highVal: hv,
        low: addTempBand(base, makeBand('__d_warm', 'PK', 200, +(lv * 3.8).toFixed(1), 0.72)),
        high: addTempBand(base, makeBand('__d_warm', 'PK', 200, +(hv * 3.8).toFixed(1), 0.72))
      };
    }
  },
  {
    id: 'vocal',
    index: 3,
    title: '人声距离与鲜活度',
    subtitle: 'Vocal Presence · 2.2–3.8 kHz',
    driverHint: '测试流星定制复合双动铁',
    listenFor: '重点听主唱站位、女声亮泽度与咬字细节：哪一个既抓耳动人又不会觉得尖锐刺耳？',
    leftLabel: '松弛退后',
    rightLabel: '贴耳鲜活',
    buildPair: (base, round, lean) => {
      const [lv, hv] = round === 0 ? [-0.85, 0.85] : lean >= 0 ? [0.2, 1.0] : [-1.0, -0.2];
      return {
        lowVal: lv,
        highVal: hv,
        low: addTempBand(base, makeBand('__d_voc', 'PK', 2800, +(lv * 3.9).toFixed(1), 1.0)),
        high: addTempBand(base, makeBand('__d_voc', 'PK', 2800, +(hv * 3.9).toFixed(1), 1.0))
      };
    }
  },
  {
    id: 'treble',
    index: 4,
    title: '高频明亮度与空气感',
    subtitle: 'Treble & Air · 5.8–14 kHz',
    driverHint: '测试流星 4 颗微型平板单元',
    listenFor: '重点听镲片、小提琴泛音、人声换气与空间残响：哪一个更显“高级通透”且没有毛刺感？',
    leftLabel: '丝绒顺滑',
    rightLabel: '璀璨通透',
    buildPair: (base, round, lean) => {
      const [lv, hv] = round === 0 ? [-0.85, 0.9] : lean >= 0 ? [0.2, 1.0] : [-1.0, -0.2];
      const make = (v: number) =>
        addTempBand(
          addTempBand(base, makeBand('__d_tr1', 'PK', 5800, +(v * 3.4).toFixed(1), 1.05)),
          makeBand('__d_tr2', 'HSC', 10000, +(v * 4.0).toFixed(1), 0.7)
        );
      return { lowVal: lv, highVal: hv, low: make(lv), high: make(hv) };
    }
  },
  {
    id: 'stage',
    index: 5,
    title: '声场结像与交叉馈送',
    subtitle: 'BS2B Crossfeed · 声像自然度',
    driverHint: '入耳式头中效应 vs 近场音箱感',
    listenFor: '闭上眼感受乐器在脑袋里的位置：更喜欢极致左右分离的“直入感”，还是略微向眉心前方聚合的“自然音箱感”？',
    leftLabel: '直入高分离',
    rightLabel: '近场自然声场',
    buildPair: (base, round, lean) => {
      if (round === 0) {
        return {
          lowVal: 0,
          highVal: 0.9,
          low: { ...base, bands: base.bands.map((b) => ({ ...b })), crossfeed: 'off' },
          high: { ...base, bands: base.bands.map((b) => ({ ...b })), crossfeed: 'cmoy' }
        };
      }
      if (lean < 0.45) {
        return {
          lowVal: 0,
          highVal: 0.35,
          low: { ...base, bands: base.bands.map((b) => ({ ...b })), crossfeed: 'off' },
          high: { ...base, bands: base.bands.map((b) => ({ ...b })), crossfeed: 'subtle' }
        };
      }
      return {
        lowVal: 0.65,
        highVal: 1.0,
        low: { ...base, bands: base.bands.map((b) => ({ ...b })), crossfeed: 'meier' },
        high: { ...base, bands: base.bands.map((b) => ({ ...b })), crossfeed: 'cmoy' }
      };
    }
  }
];

export function synthesizeDiscoveryResult(dims: DiscoveryResult['dimensions']): DiscoveryResult {
  const bands: EqBand[] = [];
  const subGain = +(dims.subBass * 4.2).toFixed(1);
  if (Math.abs(subGain) >= 0.2) bands.push(makeBand('pd_sub', 'LSC', 78, subGain, 0.7, '13mm 动圈次低频'));

  const warmGain = +(dims.warmth * 2.5).toFixed(1);
  if (Math.abs(warmGain) >= 0.2) bands.push(makeBand('pd_warm', 'PK', 210, warmGain, 0.88, '中低频厚度/暖度'));

  // Gentle universal refinement for Meteor's shared ~1.4 kHz elevation in both 711 datasets
  bands.push(makeBand('pd_mid', 'PK', 1420, -1.2, 2.0, 'Meteor 1.4k 自然修整'));

  const vocGain = +(dims.vocal * 2.6).toFixed(1);
  if (Math.abs(vocGain) >= 0.2) bands.push(makeBand('pd_voc', 'PK', 2850, vocGain, 1.3, '人声距离与鲜活度'));

  const tr1 = +(dims.treble * 1.8).toFixed(1);
  const tr2 = +(dims.treble * 2.3).toFixed(1);
  if (Math.abs(tr1) >= 0.2) bands.push(makeBand('pd_tr1', 'PK', 6000, tr1, 1.2, '下高频清晰度'));
  if (Math.abs(tr2) >= 0.2) bands.push(makeBand('pd_tr2', 'HSC', 11000, tr2, 0.7, '4×平板空气感'));

  const crossfeed = dims.stage < 0.25 ? 'off' : dims.stage < 0.55 ? 'subtle' : dims.stage < 0.82 ? 'meier' : 'cmoy';
  const warmth = dims.warmth > 0.35 ? Math.round(dims.warmth * 26) : 0;

  const traits: string[] = [];
  if (dims.subBass >= 0.35) traits.push('深潜低频');
  else if (dims.subBass <= -0.35) traits.push('清爽下盘');
  else traits.push('均衡低频');

  if (dims.warmth >= 0.35) traits.push('温润厚声');
  else if (dims.warmth <= -0.35) traits.push('高解析线条');

  if (dims.vocal >= 0.35) traits.push('贴耳人声');
  else if (dims.vocal <= -0.35) traits.push('松弛耐听');

  if (dims.treble >= 0.35) traits.push('璀璨空气感');
  else if (dims.treble <= -0.35) traits.push('丝绒顺滑高频');

  if (crossfeed !== 'off') traits.push('自然近场声场');

  const dateTag = new Date().toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' }).replace('/', '');
  const titleTag = traits.slice(0, 2).join(' · ') || '均衡参考';

  return {
    completedAt: new Date().toISOString(),
    dimensions: dims,
    presetName: `我的专属 · ${titleTag} (${dateTag})`,
    summary: `盲测偏好画像：${traits.join(' / ')}。已针对水月雨流星的 13 mm 动圈、双动铁与 4 颗微型平板生成平滑可逆的专属参量均衡，并保留 Meteor 原生声底。`,
    chain: {
      bands,
      preampDb: -3.0,
      autoPreamp: true,
      limiterGuard: true,
      crossfeed,
      warmth,
      loudness: 0,
      subBassDb: 0,
      tiltDb: 0
    }
  };
}
