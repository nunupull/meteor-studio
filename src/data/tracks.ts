import type { TrackItem } from '../types/audio';

export const BUILTIN_TRACKS: TrackItem[] = [
  {
    id: 'builtin_electronic',
    name: 'Soft Drink',
    artist: 'Nctrnm',
    genre: '电子',
    url: './tracks/01_electronic_soft_drink.ogg',
    ext: 'ogg',
    size: 3439697,
    duration: 184,
    builtin: true,
    license: 'CC BY 4.0',
    source: 'Wikimedia Commons / Nctrnm',
    bestFor: ['subBass'],
    cueSec: 15
  },
  {
    id: 'builtin_piano',
    name: '夜曲 Op. 9 No. 2',
    artist: 'Chopin · Musopen',
    genre: '钢琴',
    url: './tracks/04_piano_chopin_nocturne.ogg',
    ext: 'ogg',
    size: 2193822,
    duration: 259,
    builtin: true,
    license: 'CC0 1.0',
    source: 'Wikimedia Commons / Musopen',
    bestFor: ['warmth'],
    cueSec: 6
  },
  {
    id: 'builtin_vocal',
    name: 'Like Music',
    artist: 'Snowflake',
    genre: '女声',
    url: './tracks/02_vocal_like_music.opus',
    ext: 'opus',
    size: 2225581,
    duration: 208,
    builtin: true,
    license: 'CC BY-SA 3.0',
    source: 'Wikimedia Commons / ccMixter (Snowflake)',
    bestFor: ['vocal'],
    cueSec: 20
  },
  {
    id: 'builtin_strings',
    name: '四季 · 春',
    artist: 'Vivaldi · John Harrison',
    genre: '弦乐',
    url: './tracks/05_strings_vivaldi_spring.ogg',
    ext: 'ogg',
    size: 4299414,
    duration: 215,
    builtin: true,
    license: 'CC BY-SA 4.0',
    source: 'Wikimedia Commons / Wichita State Chamber Players',
    bestFor: ['treble'],
    cueSec: 0
  },
  {
    id: 'builtin_jazz',
    name: 'Standard Jazz Bars',
    artist: 'Jason Shaw',
    genre: '爵士',
    url: './tracks/03_jazz_standard_bars.mp3',
    ext: 'mp3',
    size: 2921697,
    duration: 182,
    builtin: true,
    license: 'CC BY 3.0',
    source: 'Wikimedia Commons / Audionautix',
    bestFor: ['stage'],
    cueSec: 6
  }
];
