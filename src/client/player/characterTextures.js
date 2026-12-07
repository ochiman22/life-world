// キャラクターのピクセルアート（16x16）を外見データから生成する
// 4方向 × 3コマ（0=立ち、1=左足、2=右足）

export const FACINGS = ['down', 'up', 'left', 'right'];
export const FRAMES = [0, 1, 2];
const SIZE = 16;
const SHOE = '#2a221c';
const EYE = '#1c1c24';

export function charTextureKey(id, facing, frame) {
  return 'char-' + id + '-' + facing + '-' + frame;
}

/** 外見から全コマのテクスチャを登録する */
export function createCharacterTextures(scene, id, look) {
  for (const facing of FACINGS) {
    for (const frame of FRAMES) {
      const key = charTextureKey(id, facing, frame);
      if (scene.textures.exists(key)) scene.textures.remove(key);
      scene.textures.addCanvas(key, drawCharacter(look, facing, frame));
    }
  }
}

export function drawCharacter(look, facing, frame) {
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  const p = (x, y, w, h, color) => { ctx.fillStyle = color; ctx.fillRect(x, y, w, h); };
  const side = facing === 'left' || facing === 'right';
  const flip = facing === 'left';
  const fx = (x, w) => (flip ? SIZE - x - w : x); // 左向きは右向きを左右反転

  // 影
  p(5, 15, 6, 1, 'rgba(0,0,0,0.28)');

  // 足（歩きのコマで片足を上げる）
  const liftL = frame === 1 ? 1 : 0;
  const liftR = frame === 2 ? 1 : 0;
  if (side) {
    p(fx(6, 2), 12, 2, 2 - liftL, look.pants);
    p(fx(6, 2), 14 - liftL, 2, 1, SHOE);
    p(fx(8, 2), 12, 2, 2 - liftR, look.pants);
    p(fx(8, 2), 14 - liftR, 2, 1, SHOE);
  } else {
    p(5, 12, 2, 2 - liftL, look.pants);
    p(5, 14 - liftL, 2, 1, SHOE);
    p(9, 12, 2, 2 - liftR, look.pants);
    p(9, 14 - liftR, 2, 1, SHOE);
  }

  // 胴体と腕
  p(4, 8, 8, 4, look.shirt);
  p(4, 11, 8, 1, shade(look.shirt));
  if (side) {
    const swing = frame === 1 ? -1 : frame === 2 ? 1 : 0;
    p(fx(7, 2), 9 + swing, 2, 2, shade(look.shirt));
    p(fx(7, 2), 11 + swing, 2, 1, look.skin);
  } else {
    p(3, 8, 1, 3, look.shirt);
    p(12, 8, 1, 3, look.shirt);
    p(3, 11, 1, 1, look.skin);
    p(12, 11, 1, 1, look.skin);
  }

  // 頭
  p(4, 2, 8, 6, look.skin);
  p(4, 7, 8, 1, shade(look.skin));

  // 目
  if (facing === 'down') {
    p(6, 5, 1, 1, EYE);
    p(9, 5, 1, 1, EYE);
  } else if (side) {
    p(fx(10, 1), 5, 1, 1, EYE);
  }

  // 髪
  drawHair(p, fx, look, facing, side);
  return canvas;
}

function drawHair(p, fx, look, facing, side) {
  const c = look.hair;
  if (look.hairStyle === 'bald') return;
  if (facing === 'up') {
    p(4, 1, 8, 6, c);
    if (look.hairStyle === 'long') p(4, 7, 8, 2, c);
  } else if (side) {
    p(4, 1, 8, 3, c);
    p(fx(4, 3), 3, 3, 3, c);
    if (look.hairStyle === 'long') p(fx(4, 3), 6, 3, 3, c);
  } else {
    p(4, 1, 8, 3, c);
    p(4, 4, 1, 2, c);
    p(11, 4, 1, 2, c);
    if (look.hairStyle === 'long') {
      p(3, 3, 1, 6, c);
      p(12, 3, 1, 6, c);
    }
  }
  if (look.hairStyle === 'spiky') {
    p(5, 0, 1, 1, c);
    p(8, 0, 1, 1, c);
    p(11, 0, 1, 1, c);
  }
}

/** 色を少し暗くする（影用） */
function shade(hex) {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.floor(((n >> 16) & 255) * 0.78);
  const g = Math.floor(((n >> 8) & 255) * 0.78);
  const b = Math.floor((n & 255) * 0.78);
  return '#' + ((r << 16) | (g << 8) | b).toString(16).padStart(6, '0');
}
