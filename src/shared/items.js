// アイテムの定義
// 新しいアイテムはここに追加する。数値は「仮」のものがあり、遊びながら調整する。
// food: 食べると増える空腹の値 / seed: 植えると育つ作物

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
};

// 人生の始まりに持っているもの（仕様：最低限の食料）
export const STARTING_ITEMS = [['bread', 3]];

export function itemName(id) {
  return ITEMS[id] ? ITEMS[id].name : id;
}
