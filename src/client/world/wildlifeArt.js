// 動物と乗り物のドット絵（手続きで描く）。テクスチャとして1回だけ登録する
import { Pixels, shade } from '../art/Pixels.js';
import { createCharacterTextures } from '../player/characterTextures.js';

/** ゾンビの見た目（人の絵を緑っぽくしたもの） */
export const ZOMBIE_LOOK = { skin: '#8fb07a', hair: '#34301f', hairStyle: 'short', shirt: '#56604a', pants: '#3a3832' };

// 右向き・2コマ（0=立つ/歩く1, 1=歩く2）
function rabbit(f) {
  const p = new Pixels(14, 12);
  const c = '#a8907a';
  p.ellipse(6, 7.5, 4.5, 3, c);
  p.ellipse(10, 5, 2.5, 2.2, c);
  p.rect(9, 0, 1, 4, c); p.rect(11, 0, 1, 4, c);
  p.rect(9, 1, 1, 2, '#e8b8b0');
  p.set(11, 5, '#1d1410');
  p.rect(1, 6, 2, 2, '#f2ece2');
  p.rect(f ? 3 : 4, 10, 2, 1, shade(c, -0.25)); p.rect(f ? 8 : 7, 10, 2, 1, shade(c, -0.25));
  p.recolor((x, y) => y >= 9 && x < 9, shade(c, -0.15));
  p.outline();
  p.underEllipse(7, 11, 5, 1, 'rgba(0,0,0,.25)');
  return p;
}

function deer(f) {
  const p = new Pixels(22, 22);
  const c = '#a8703e';
  p.ellipse(9, 12, 7, 3.6, c);
  p.recolor((x, y) => y >= 14, shade(c, -0.15));
  p.rect(14, 5, 3, 7, c);
  p.ellipse(17.5, 5, 3, 2, c);
  p.set(18, 4, '#1d1410');
  p.rect(20, 5, 1, 1, '#2a1a10');
  // 角
  const a = '#e6d3a8';
  p.rect(15, 0, 1, 3, a); p.rect(14, 1, 1, 1, a); p.rect(17, 0, 1, 3, a); p.rect(18, 1, 1, 1, a);
  // 白い斑点としっぽ
  p.set(6, 10, '#e8d4b0'); p.set(9, 11, '#e8d4b0'); p.set(11, 10, '#e8d4b0');
  p.rect(2, 10, 1, 2, '#f2ece2');
  const leg = shade(c, -0.3);
  const o = f ? 1 : 0;
  p.rect(4 + o, 15, 1, 5, leg); p.rect(6 - o, 15, 1, 5, leg); p.rect(12 + o, 15, 1, 5, leg); p.rect(14 - o, 15, 1, 5, leg);
  p.outline();
  p.underEllipse(10, 21, 8, 1, 'rgba(0,0,0,.25)');
  return p;
}

function boar(f) {
  const p = new Pixels(20, 14);
  const c = '#5a4232';
  p.ellipse(9, 7, 7.5, 4, c);
  p.rect(3, 3, 9, 2, shade(c, -0.25)); // 背中の毛
  p.ellipse(15.5, 8, 3, 2.6, c);
  p.rect(18, 8, 2, 2, '#c08a7a');
  p.set(16, 7, '#1d1410');
  p.rect(17, 10, 1, 2, '#f2ece2'); // きば
  p.rect(14, 4, 2, 2, shade(c, -0.3));
  const leg = shade(c, -0.35);
  const o = f ? 1 : 0;
  p.rect(4 + o, 10, 2, 3, leg); p.rect(7 - o, 10, 2, 3, leg); p.rect(11 + o, 10, 2, 3, leg); p.rect(14 - o, 10, 2, 3, leg);
  p.outline();
  p.underEllipse(10, 13, 8, 1, 'rgba(0,0,0,.25)');
  return p;
}

const DRAW = { rabbit, deer, boar };

/** 動物のテクスチャのキー */
export function animalKey(kind, frame, left) {
  return `an-${kind}-${frame}${left ? '-l' : ''}`;
}

export function registerWildlifeTextures(scene) {
  if (scene.textures.exists(animalKey('rabbit', 0, false))) return;
  for (const [kind, draw] of Object.entries(DRAW)) {
    for (const frame of [0, 1]) {
      const pic = draw(frame);
      scene.textures.addCanvas(animalKey(kind, frame, false), pic.toCanvas());
      scene.textures.addCanvas(animalKey(kind, frame, true), pic.flipped().toCanvas());
    }
  }
  createCharacterTextures(scene, 'zombie', ZOMBIE_LOOK);
  registerVehicleTextures(scene);
  registerEffectTextures(scene);
}

// ---- 乗り物（人の前に重ねて描く。足元が下端） ----

function bikeSide() {
  const p = new Pixels(22, 13);
  const wheel = (cx) => {
    p.ellipse(cx, 8.5, 4, 4, '#2a2a2e');
    p.ellipse(cx, 8.5, 2.6, 2.6, null);
    for (let y = 6; y <= 11; y++) for (let x = cx - 3; x <= cx + 3; x++) if (Math.hypot(x + 0.5 - cx, y + 0.5 - 8.5) < 2.6) p.set(x, y, null);
    p.set(cx, 8, '#9a9a9a');
  };
  wheel(4); wheel(17);
  const fr = '#c0392b';
  for (let i = 0; i < 9; i++) p.set(5 + i, 8 - Math.floor(i / 3), fr);
  for (let i = 0; i < 6; i++) p.set(10 + i, 5 + Math.floor(i / 2), fr);
  p.rect(9, 3, 4, 1, '#3a2a1a'); // サドル
  p.rect(15, 2, 1, 4, '#888'); p.rect(14, 2, 3, 1, '#555'); // ハンドル
  p.outline();
  return p;
}

function bikeFront() {
  const p = new Pixels(12, 13);
  p.rect(5, 5, 2, 8, '#2a2a2e');
  p.rect(1, 3, 10, 1, '#555');
  p.rect(5, 4, 2, 2, '#c0392b');
  p.outline();
  return p;
}

function carSide() {
  const p = new Pixels(34, 18);
  const body = '#2f6fb0';
  p.rect(1, 7, 32, 7, body);
  p.rect(7, 2, 18, 5, body);
  p.rect(9, 3, 6, 4, '#a9d3ee'); p.rect(17, 3, 6, 4, '#a9d3ee');
  p.rect(1, 7, 32, 1, shade(body, 0.25));
  p.rect(1, 12, 32, 2, shade(body, -0.3));
  p.rect(31, 8, 2, 2, '#ffe9a0'); p.rect(1, 8, 1, 2, '#e05040');
  const wheel = (cx) => { p.ellipse(cx, 14, 3.4, 3.4, '#202024'); p.rect(cx - 1, 13, 2, 2, '#9a9a9a'); };
  wheel(8); wheel(26);
  p.outline();
  p.underEllipse(17, 17, 15, 1.2, 'rgba(0,0,0,.3)');
  return p;
}

function carFront(back) {
  const p = new Pixels(24, 18);
  const body = '#2f6fb0';
  p.rect(1, 6, 22, 9, body);
  p.rect(4, 1, 16, 5, body);
  p.rect(5, 2, 14, 4, back ? '#7fa9c6' : '#a9d3ee');
  p.rect(1, 6, 22, 1, shade(body, 0.25));
  if (back) { p.rect(2, 9, 3, 2, '#e05040'); p.rect(19, 9, 3, 2, '#e05040'); } else {
    p.rect(2, 9, 3, 2, '#ffe9a0'); p.rect(19, 9, 3, 2, '#ffe9a0'); p.rect(8, 10, 8, 2, shade(body, -0.35));
  }
  p.rect(1, 15, 4, 3, '#202024'); p.rect(19, 15, 4, 3, '#202024');
  p.outline();
  return p;
}

/** 乗り物のテクスチャのキー（code: 1=自転車 2=車） */
export function vehicleKey(code, facing) {
  const view = facing === 'left' || facing === 'right' ? 'side' : facing === 'up' ? 'back' : 'front';
  if (code === 1) return view === 'side' ? `veh-1-side${facing === 'left' ? '-l' : ''}` : 'veh-1-front';
  return view === 'side' ? `veh-2-side${facing === 'left' ? '-l' : ''}` : `veh-2-${view}`;
}

function registerVehicleTextures(scene) {
  const add = (key, pic) => scene.textures.addCanvas(key, pic.toCanvas());
  const bs = bikeSide();
  add('veh-1-side', bs); add('veh-1-side-l', bs.flipped()); add('veh-1-front', bikeFront());
  const cs = carSide();
  add('veh-2-side', cs); add('veh-2-side-l', cs.flipped()); add('veh-2-front', carFront(false)); add('veh-2-back', carFront(true));
}

// ---- 銃のエフェクト ----
function registerEffectTextures(scene) {
  const c = document.createElement('canvas');
  c.width = 2; c.height = 2;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#ffe9a0';
  ctx.fillRect(0, 0, 2, 2);
  scene.textures.addCanvas('fx-tracer', c);
  const b = new Pixels(28, 28);
  b.ellipse(14, 14, 13, 13, '#ff8a2a');
  b.ellipse(14, 14, 9, 9, '#ffc94a');
  b.ellipse(14, 14, 4.5, 4.5, '#fff2c0');
  scene.textures.addCanvas('fx-boom', b.toCanvas());
}
