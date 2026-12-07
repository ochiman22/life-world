// アイテムの定義
// 新しいアイテムはここに追加する。数値は「仮」のものがあり、遊びながら調整する。
// food: 食べると増える空腹の値 / seed: 植えると育つ作物
// tool: 手に持って使う道具 / damage: 攻撃したときのダメージ（素手は8）
// place: 置くと建物になる（地形の種類の番号）

import { T } from './terrain.js';

export const ITEMS = {
  wood: { name: '木材', stack: 99 },
  stone: { name: '石', stack: 99 },
  bread: { name: 'パン', stack: 20, food: 30 },
  berry: { name: '木の実', stack: 99, food: 8 },
  fiber: { name: '草', stack: 99 },
  seed_wheat: { name: '小麦の種', stack: 99, seed: 'wheat' },
  seed_carrot: { name: 'にんじんの種', stack: 99, seed: 'carrot' },
  wheat: { name: '小麦', stack: 99 },
  carrot: { name: 'にんじん', stack: 50, food: 12 },
  water: { name: '水', stack: 10 },
  saltwater: { name: '海水', stack: 10 },

  // 道具（手に持って使う）
  hoe: { name: '石のクワ', stack: 1, tool: 'hoe', damage: 10 },
  axe: { name: '石の斧', stack: 1, tool: 'axe', damage: 15 },
  pickaxe: { name: '石のつるはし', stack: 1, tool: 'pickaxe', damage: 12 },
  knife: { name: '石のナイフ', stack: 1, tool: 'knife', damage: 22 }, // 武器
  watering_can: { name: 'じょうろ', stack: 1, tool: 'watering_can' },
  bowl: { name: '木の器', stack: 5, tool: 'bowl' },

  // 置くもの（建物）
  wood_floor: { name: '木の床', stack: 99, place: T.WOOD_FLOOR },
  wood_wall: { name: '木の壁', stack: 99, place: T.WOOD_WALL },
  stone_wall: { name: '石の壁', stack: 99, place: T.STONE_WALL },
  door: { name: '木の扉', stack: 20, place: T.DOOR },
  workbench: { name: '作業台', stack: 5, place: T.WORKBENCH },
  campfire: { name: '焚き火', stack: 5, place: T.CAMPFIRE },
};

/** 建物のマスから、壊したときに戻るアイテム */
export const ITEM_FOR_STRUCTURE = Object.fromEntries(
  Object.entries(ITEMS).filter(([, d]) => d.place !== undefined).map(([id, d]) => [d.place, id]),
);

// 人生の始まりに持っているもの（仕様：最低限の食料）
export const STARTING_ITEMS = [['bread', 3]];

export function itemName(id) {
  return ITEMS[id] ? ITEMS[id].name : id;
}
