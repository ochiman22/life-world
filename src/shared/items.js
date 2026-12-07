// アイテムの定義
// 新しいアイテムはここに追加する。数値は「仮」のものがあり、遊びながら調整する。

export const ITEMS = {
  wood: { name: '木材', stack: 99 },
  stone: { name: '石', stack: 99 },
};

export function itemName(id) {
  return ITEMS[id] ? ITEMS[id].name : id;
}
