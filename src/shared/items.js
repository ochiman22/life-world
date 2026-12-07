// アイテムの定義
// 新しいアイテムはここに追加する。数値は「仮」のものがあり、遊びながら調整する。
// food: 食べると増える空腹の値 / seed: 植えると育つ作物
// tool: 手に持って使う道具 / damage: 攻撃したときのダメージ（素手は8）
// place: 置くと建物になる（地形の種類の番号）
// gun: 撃てる（弾を使う） / vehicle: 手に持っている間は乗っている / cook: 焚き火で焼くと変わる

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
  iron_ore: { name: '鉄鉱石', stack: 99 },   // 岩からときどき取れる・ゾンビが落とす
  raw_meat: { name: '生肉', stack: 20, food: 5, cook: 'cooked_meat' }, // 焚き火で焼くと焼き肉
  cooked_meat: { name: '焼き肉', stack: 20, food: 35 },
  hide: { name: '毛皮', stack: 50 },
  ammo: { name: '弾', stack: 99 },
  grenade: { name: '擲弾', stack: 20 },
  fuel: { name: '燃料', stack: 20 },

  // 道具（手に持って使う）
  hoe: { name: '石のクワ', stack: 1, tool: 'hoe', damage: 10 },
  axe: { name: '石の斧', stack: 1, tool: 'axe', damage: 15 },
  pickaxe: { name: '石のつるはし', stack: 1, tool: 'pickaxe', damage: 12 },
  knife: { name: '石のナイフ', stack: 1, tool: 'knife', damage: 22 }, // 武器
  watering_can: { name: 'じょうろ', stack: 1, tool: 'watering_can' },
  bowl: { name: '木の器', stack: 5, tool: 'bowl' },

  // 銃（ハンターが作れる。攻撃ボタンで撃つ。弾を使う）
  rifle: {
    name: '猟銃', stack: 1, tool: 'gun', damage: 8,
    gun: { damage: 30, rangeTiles: 14, ammo: 'ammo', cooldownMs: 800 },
  },
  grenade_launcher: {
    name: 'グレネードランチャー', stack: 1, tool: 'gun', damage: 8,
    gun: { damage: 40, rangeTiles: 11, ammo: 'grenade', cooldownMs: 1400, blastPx: 30 },
  },

  // 乗り物（発明家が作れる。手に持っている間、乗っている）
  bicycle: { name: '自転車', stack: 1, vehicle: { code: 1, mul: 1.8 } },
  car: { name: '車', stack: 1, vehicle: { code: 2, mul: 2.8, fuel: 'fuel', fuelSec: 90 } },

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
