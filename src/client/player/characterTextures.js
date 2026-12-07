// キャラクターのピクセルアート（16x24）を外見データから生成する
// 4方向 × 3コマ（0=立ち、1=左足、2=右足）。黒い縁取り・目・影つき。
// 足元が位置の基準なので、スプライトの原点は (0.5, CHAR_ORIGIN_Y)。

import { Pixels, shade } from '../art/Pixels.js';

export const FACINGS = ['down', 'up', 'left', 'right'];
export const FRAMES = [0, 1, 2];
export const CHAR_W = 16;
export const CHAR_H = 24;
export const CHAR_ORIGIN_Y = 22 / 24; // 靴の下あたり

const EYE = '#2a2030';
const SHOE = '#3a2a20';
const SHADOW = 'rgba(0,0,0,0.28)';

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
  if (facing === 'left') return drawSide(look, frame).flipped().outline().toCanvas();
  if (facing === 'right') return drawSide(look, frame).outline().toCanvas();
  return (facing === 'up' ? drawBack(look, frame) : drawFront(look, frame)).outline().toCanvas();
}

function palette(look) {
  return {
    skin: look.skin,
    skinDark: shade(look.skin, -0.18),
    hair: look.hair,
    hairDark: shade(look.hair, -0.3),
    hairLight: shade(look.hair, 0.25),
    shirt: look.shirt,
    shirtDark: shade(look.shirt, -0.25),
    shirtLight: shade(look.shirt, 0.18),
    pants: look.pants,
    pantsDark: shade(look.pants, -0.3),
  };
}

/** 正面 */
function drawFront(look, frame) {
  const c = palette(look);
  const p = new Pixels(CHAR_W, CHAR_H);
  p.under(4, 21, 8, 2, SHADOW);

  // 脚と靴（歩きのコマで片足を上げる）
  const liftL = frame === 1 ? 1 : 0;
  const liftR = frame === 2 ? 1 : 0;
  p.rect(5, 17, 3, 3 - liftL, c.pants);
  p.rect(8, 17, 3, 3 - liftR, c.pantsDark);
  p.rect(5, 20 - liftL, 3, 1, SHOE);
  p.rect(8, 20 - liftR, 3, 1, SHOE);

  // 胴体と腕（腕は歩きに合わせて少し揺れる）
  p.rect(4, 11, 8, 6, c.shirt);
  p.rect(10, 11, 2, 6, c.shirtDark);
  p.rect(4, 11, 2, 1, c.shirtLight);
  p.rect(7, 11, 2, 1, c.skinDark); // 襟元
  const swingL = frame === 1 ? 1 : 0;
  const swingR = frame === 2 ? 1 : 0;
  p.rect(3, 11 + swingL, 1, 4, c.shirtDark);
  p.rect(12, 11 + swingR, 1, 4, c.shirtDark);
  p.set(3, 15 + swingL, c.skin);
  p.set(12, 15 + swingR, c.skin);
  p.rect(4, 16, 8, 1, c.pantsDark); // ベルト

  // 頭
  head(p, c, 3, 2, 10, 9);
  p.rect(11, 3, 1, 7, c.skinDark);
  // 目とほほ
  p.rect(5, 7, 1, 2, EYE);
  p.rect(10, 7, 1, 2, EYE);
  p.set(4, 9, shade(c.skin, -0.08));
  p.set(11, 9, shade(c.skin, -0.08));

  hairFront(p, c, look.hairStyle);
  return p;
}

/** 後ろ姿 */
function drawBack(look, frame) {
  const c = palette(look);
  const p = new Pixels(CHAR_W, CHAR_H);
  p.under(4, 21, 8, 2, SHADOW);
  const liftL = frame === 1 ? 1 : 0;
  const liftR = frame === 2 ? 1 : 0;
  p.rect(5, 17, 3, 3 - liftL, c.pantsDark);
  p.rect(8, 17, 3, 3 - liftR, c.pants);
  p.rect(5, 20 - liftL, 3, 1, SHOE);
  p.rect(8, 20 - liftR, 3, 1, SHOE);
  p.rect(4, 11, 8, 6, c.shirtDark);
  p.rect(5, 11, 6, 5, c.shirt);
  p.rect(3, 11 + liftR, 1, 4, c.shirtDark);
  p.rect(12, 11 + liftL, 1, 4, c.shirtDark);
  p.set(3, 15 + liftR, c.skin);
  p.set(12, 15 + liftL, c.skin);
  p.rect(4, 16, 8, 1, c.pantsDark);

  head(p, c, 3, 2, 10, 9);
  if (look.hairStyle === 'bald') {
    p.rect(5, 3, 3, 1, shade(c.skin, 0.2));
    return p;
  }
  // 頭の後ろはほぼ髪
  head(p, { skin: c.hair }, 3, 2, 10, 9);
  p.rect(10, 4, 2, 6, c.hairDark);
  p.rect(5, 3, 3, 1, c.hairLight);
  p.rect(4, 4, 1, 2, c.hairLight);
  if (look.hairStyle === 'long') {
    p.rect(4, 11, 8, 3, c.hair);
    p.rect(10, 11, 2, 3, c.hairDark);
  }
  if (look.hairStyle === 'spiky') spikes(p, c);
  return p;
}

/** 横向き（右）。左向きはこれを反転する */
function drawSide(look, frame) {
  const c = palette(look);
  const p = new Pixels(CHAR_W, CHAR_H);
  p.under(4, 21, 8, 2, SHADOW);

  // 脚：歩きのコマで前後に開く
  if (frame === 0) {
    p.rect(6, 17, 4, 3, c.pants);
    p.rect(6, 17, 1, 3, c.pantsDark);
    p.rect(6, 20, 5, 1, SHOE);
  } else {
    const front = frame === 1 ? 0 : 1;
    p.rect(5 + front, 17, 2, 3, c.pantsDark); // 奥の脚
    p.rect(4 + front, 20, 3, 1, SHOE);
    p.rect(8 - front, 17, 2, 3, c.pants);      // 手前の脚
    p.rect(8 - front, 20, 3, 1, SHOE);
  }

  // 胴体と腕（腕を前後に振る）
  p.rect(5, 11, 6, 6, c.shirt);
  p.rect(5, 11, 1, 6, c.shirtDark);
  p.rect(9, 11, 2, 1, c.shirtLight);
  p.rect(5, 16, 6, 1, c.pantsDark);
  const swing = frame === 1 ? 1 : frame === 2 ? -1 : 0;
  p.rect(7 + swing, 12, 2, 3, c.shirtDark);
  p.rect(7 + swing, 15, 2, 1, c.skin);

  // 頭（顔は右側）
  head(p, c, 4, 2, 9, 9);
  p.rect(4, 3, 1, 7, c.skinDark);
  p.rect(11, 7, 1, 2, EYE);
  p.set(13, 8, c.skin); // 鼻先
  hairSide(p, c, look.hairStyle);
  return p;
}

/** 角を落とした頭の形 */
function head(p, c, x, y, w, h) {
  p.rect(x + 1, y, w - 2, h, c.skin);
  p.rect(x, y + 1, w, h - 2, c.skin);
}

function hairFront(p, c, style) {
  if (style === 'bald') {
    p.rect(5, 2, 3, 1, shade(c.skin, 0.2));
    return;
  }
  p.rect(4, 2, 8, 1, c.hair);
  p.rect(3, 3, 10, 2, c.hair);
  // 前髪（ぎざぎざ）
  for (const x of [3, 4, 6, 7, 9, 11, 12]) p.set(x, 5, c.hair);
  p.rect(3, 6, 1, 2, c.hair);
  p.rect(12, 6, 1, 2, c.hair);
  p.rect(5, 3, 3, 1, c.hairLight);
  p.rect(10, 3, 2, 2, c.hairDark);
  if (style === 'long') {
    p.rect(2, 5, 2, 8, c.hair);
    p.rect(12, 5, 2, 8, c.hairDark);
  }
  if (style === 'spiky') spikes(p, c);
}

function hairSide(p, c, style) {
  if (style === 'bald') {
    p.rect(7, 2, 3, 1, shade(c.skin, 0.2));
    return;
  }
  p.rect(5, 2, 7, 1, c.hair);
  p.rect(4, 3, 9, 2, c.hair);
  p.rect(4, 5, 3, 5, c.hair);      // 後ろ側
  p.rect(4, 6, 1, 3, c.hairDark);
  p.set(11, 5, c.hair);             // 前髪
  p.set(12, 5, c.hair);
  p.set(7, 7, c.skinDark);          // 耳
  p.rect(7, 3, 3, 1, c.hairLight);
  if (style === 'long') p.rect(3, 5, 4, 8, c.hair);
  if (style === 'spiky') spikes(p, c);
}

function spikes(p, c) {
  for (const x of [4, 7, 10, 12]) p.set(x, 1, c.hair);
  p.set(5, 1, c.hairDark);
}
