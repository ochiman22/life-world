// 音（BGM と効果音）。音声ファイルは使わず、Web Audio でその場で作る（著作権の心配がない・軽い）
//
// ・iPhone は「画面に触れたあと」でないと音が出せないので、最初のタッチで鳴らせるようにする
// ・BGM：ゆったりしたチップチューン。昼は明るい音階、夜は暗い音階でゆっくり
// ・設定（BGM / 効果音 のオン・オフ）は端末に保存する

const KEY = 'lifeworld.sound';

// 音階（MIDIノート番号）
const DAY_SCALE = [60, 62, 64, 67, 69, 72, 74, 76];   // ドレミソラ（明るい）
const NIGHT_SCALE = [57, 60, 62, 64, 67, 69, 72, 74]; // ラドレミソ（少し暗い）
const DAY_CHORDS = [[48, 55], [45, 52], [41, 48], [43, 50]];   // C Am F G
const NIGHT_CHORDS = [[45, 52], [41, 48], [43, 50], [40, 47]]; // Am F G Em

function hz(note) {
  return 440 * 2 ** ((note - 69) / 12);
}

export class Sound {
  constructor() {
    this.ctx = null;
    this.settings = { bgm: true, se: true };
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (saved) Object.assign(this.settings, saved);
    } catch { /* 保存できない環境でも動く */ }
    this.night = false;
    this.nextBeat = 0;
    this.beat = 0;
    this.timer = null;
    this.lastPlayed = new Map(); // 同じ音の鳴らしすぎを防ぐ
    const unlock = () => this.unlock();
    window.addEventListener('pointerdown', unlock, { capture: true });
    window.addEventListener('keydown', unlock, { capture: true });
  }

  /** 最初の操作で音を出せるようにする */
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.9;
      this.master.connect(this.ctx.destination);
      this.bgmGain = this.ctx.createGain();
      this.bgmGain.gain.value = this.settings.bgm ? 0.16 : 0;
      this.bgmGain.connect(this.master);
      this.seGain = this.ctx.createGain();
      this.seGain.gain.value = this.settings.se ? 0.5 : 0;
      this.seGain.connect(this.master);
      this.noiseBuf = this.makeNoise();
      this.startBgm();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  save() {
    try { localStorage.setItem(KEY, JSON.stringify(this.settings)); } catch { /* 無視 */ }
  }

  setBgm(on) {
    this.settings.bgm = on;
    this.save();
    if (this.bgmGain) this.bgmGain.gain.setTargetAtTime(on ? 0.16 : 0, this.ctx.currentTime, 0.2);
  }

  setSe(on) {
    this.settings.se = on;
    this.save();
    if (this.seGain) this.seGain.gain.value = on ? 0.5 : 0;
  }

  /** 夜は BGM を暗くゆっくりにする */
  setNight(night) {
    this.night = night;
  }

  makeNoise() {
    const len = this.ctx.sampleRate;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  // ---- 小さな部品 ----

  /** 音程のある音（type: square / triangle / sine / sawtooth） */
  tone(out, { type = 'square', freq, to = null, at = 0, dur = 0.12, vol = 0.3, attack = 0.005 }) {
    const t = this.ctx.currentTime + at;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  /** ノイズ（打撃・銃・爆発・水など） */
  noise(out, { at = 0, dur = 0.1, vol = 0.3, filter = 'lowpass', freq = 1200, to = null, q = 0.8 }) {
    const t = this.ctx.currentTime + at;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter();
    f.type = filter;
    f.frequency.setValueAtTime(freq, t);
    if (to) f.frequency.exponentialRampToValueAtTime(to, t + dur);
    f.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(out);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.02);
  }

  // ---- 効果音 ----

  /**
   * 効果音を鳴らす
   * @param {string} name
   * @param {number} [volume] 0〜1（遠くの音は小さく）
   */
  play(name, volume = 1) {
    if (!this.ctx || !this.settings.se || volume <= 0.02) return;
    const now = performance.now();
    if (now - (this.lastPlayed.get(name) || 0) < 45) return;
    this.lastPlayed.set(name, now);
    const out = this.ctx.createGain();
    out.gain.value = Math.min(1, volume);
    out.connect(this.seGain);
    const S = SFX[name];
    if (S) S(this, out);
  }

  // ---- BGM（先の拍まで少しずつ予約していく） ----

  startBgm() {
    this.nextBeat = this.ctx.currentTime + 0.3;
    this.timer = setInterval(() => this.scheduleBgm(), 120);
  }

  scheduleBgm() {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const ahead = this.ctx.currentTime + 0.5;
    while (this.nextBeat < ahead) {
      this.playBeat(this.beat, this.nextBeat - this.ctx.currentTime);
      const bpm = this.night ? 68 : 84;
      this.nextBeat += 60 / bpm / 2; // 8分音符
      this.beat++;
    }
  }

  playBeat(i, at) {
    const out = this.bgmGain;
    const night = this.night;
    const chords = night ? NIGHT_CHORDS : DAY_CHORDS;
    const scale = night ? NIGHT_SCALE : DAY_SCALE;
    const bar = Math.floor(i / 8);
    const step = i % 8;
    const chord = chords[bar % chords.length];
    // ベース（小節の頭と半ば）
    if (step === 0 || step === 4) {
      this.tone(out, { type: 'triangle', freq: hz(chord[step === 0 ? 0 : 1] - 12), at, dur: 0.9, vol: 0.5, attack: 0.02 });
    }
    // やわらかい和音（小節の頭）
    if (step === 0) {
      for (const n of chord) this.tone(out, { type: 'sine', freq: hz(n + 12), at, dur: 1.8, vol: 0.12, attack: 0.15 });
    }
    // メロディ：決まった形をくり返しつつ、少しだけ揺らす（同じ小節では同じ旋律）
    const pattern = night ? [0, -1, 2, -1, 1, -1, -1, -1] : [0, -1, 2, 3, -1, 4, 2, -1];
    const p = pattern[step];
    if (p >= 0) {
      const seed = (bar * 7 + step * 3) % 5;
      const deg = (p + seed + (bar % 4)) % scale.length;
      this.tone(out, { type: night ? 'triangle' : 'square', freq: hz(scale[deg]), at, dur: night ? 0.55 : 0.28, vol: night ? 0.22 : 0.09, attack: 0.01 });
    }
  }
}

const SFX = {
  // 道具を振る・採集
  swing: (s, o) => s.noise(o, { dur: 0.09, vol: 0.25, filter: 'bandpass', freq: 2200, to: 700, q: 1.2 }),
  chop: (s, o) => { s.noise(o, { dur: 0.07, vol: 0.5, freq: 900 }); s.tone(o, { type: 'square', freq: 180, to: 90, dur: 0.06, vol: 0.15 }); },
  // 何かを手に入れた
  pickup: (s, o) => { s.tone(o, { freq: 880, dur: 0.06, vol: 0.12 }); s.tone(o, { freq: 1320, at: 0.06, dur: 0.08, vol: 0.12 }); },
  craft: (s, o) => { s.tone(o, { freq: 523, dur: 0.08, vol: 0.14 }); s.tone(o, { freq: 659, at: 0.08, dur: 0.08, vol: 0.14 }); s.tone(o, { freq: 784, at: 0.16, dur: 0.14, vol: 0.14 }); },
  place: (s, o) => { s.noise(o, { dur: 0.08, vol: 0.4, freq: 500 }); s.tone(o, { type: 'triangle', freq: 140, to: 80, dur: 0.1, vol: 0.4 }); },
  eat: (s, o) => { for (let i = 0; i < 3; i++) s.noise(o, { at: i * 0.11, dur: 0.06, vol: 0.3, filter: 'bandpass', freq: 1500, q: 2 }); },
  drink: (s, o) => { s.tone(o, { type: 'sine', freq: 400, to: 900, dur: 0.12, vol: 0.3 }); s.tone(o, { type: 'sine', freq: 500, to: 1000, at: 0.14, dur: 0.12, vol: 0.25 }); },
  sizzle: (s, o) => s.noise(o, { dur: 0.6, vol: 0.18, filter: 'highpass', freq: 3000 }),
  till: (s, o) => s.noise(o, { dur: 0.1, vol: 0.4, freq: 400 }),
  water: (s, o) => s.noise(o, { dur: 0.35, vol: 0.2, filter: 'bandpass', freq: 1800, to: 900, q: 1 }),
  // 戦い
  hit: (s, o) => { s.noise(o, { dur: 0.08, vol: 0.5, freq: 700 }); s.tone(o, { type: 'square', freq: 220, to: 110, dur: 0.08, vol: 0.2 }); },
  hurt: (s, o) => { s.tone(o, { type: 'sawtooth', freq: 300, to: 120, dur: 0.18, vol: 0.25 }); s.noise(o, { dur: 0.1, vol: 0.4, freq: 900 }); },
  shot: (s, o) => { s.noise(o, { dur: 0.18, vol: 0.7, freq: 3000, to: 300 }); s.tone(o, { type: 'square', freq: 120, to: 50, dur: 0.1, vol: 0.3 }); },
  boom: (s, o) => { s.noise(o, { dur: 0.8, vol: 0.9, freq: 900, to: 60 }); s.tone(o, { type: 'sine', freq: 90, to: 30, dur: 0.6, vol: 0.6 }); },
  // 知らせ
  warn: (s, o) => s.tone(o, { type: 'square', freq: 160, dur: 0.12, vol: 0.12 }),
  ui: (s, o) => s.tone(o, { freq: 660, dur: 0.04, vol: 0.08 }),
  job: (s, o) => { [523, 659, 784, 1047].forEach((f, i) => s.tone(o, { freq: f, at: i * 0.09, dur: 0.16, vol: 0.12 })); },
  death: (s, o) => { [392, 330, 262, 196].forEach((f, i) => s.tone(o, { type: 'triangle', freq: f, at: i * 0.28, dur: 0.4, vol: 0.35 })); },
};
