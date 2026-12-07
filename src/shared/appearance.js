// キャラクターの基本外見（ランダム生成）
// 課金の見た目アイテムは、将来この上に「重ねて表示する」形で追加する。
// 能力値には一切関係しない。

import { pick } from './random.js';

export const SKIN_TONES = ['#f6d7b8', '#eac096', '#d29e74', '#a86f4c', '#7a4b31', '#5a3522'];
export const HAIR_COLORS = ['#2b1d14', '#4a2f1d', '#7b4a24', '#b07a3c', '#d9b25f', '#8c8c8c', '#3a3a48', '#7d2e22'];
export const HAIR_STYLES = ['short', 'long', 'spiky', 'bald'];
// 初期の衣服は「最低限」なので、落ち着いた布の色だけ
export const SHIRT_COLORS = ['#8a7a5c', '#6e7b5a', '#7a6a58', '#9a8f74', '#5f6b6e'];
export const PANTS_COLORS = ['#4d4236', '#3e4a3c', '#55493b', '#3f4247'];

export function randomAppearance(rng = Math.random) {
  return {
    skin: pick(SKIN_TONES, rng),
    hair: pick(HAIR_COLORS, rng),
    hairStyle: pick(HAIR_STYLES, rng),
    shirt: pick(SHIRT_COLORS, rng),
    pants: pick(PANTS_COLORS, rng),
  };
}
