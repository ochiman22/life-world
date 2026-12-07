// 動物とモンスターの定義（数値は仮の値）
//
// ・うさぎ・シカ：人が近づくと逃げる。攻撃されても逃げる
// ・イノシシ：ふだんはのんびり。攻撃されると追いかけてきて噛みつく
// ・ゾンビ（モンスター）：夜だけ人の近くに現れ、追いかけてくる。朝になると消える。安全地帯には入れない
// ・倒すと、倒した人の持ち物に肉や毛皮が入る（ハンターは肉+1）

export const ANIMALS = {
  rabbit: {
    code: 0, name: 'うさぎ', hp: 10, walk: 1.2, fast: 5.0, fear: 4,
    drops: [['raw_meat', 1], ['hide', 1]], count: 50,
  },
  deer: {
    code: 1, name: 'シカ', hp: 30, walk: 1.0, fast: 5.5, fear: 6,
    drops: [['raw_meat', 3], ['hide', 2]], count: 30,
  },
  boar: {
    code: 2, name: 'イノシシ', hp: 45, walk: 0.9, fast: 4.2, bite: 8,
    drops: [['raw_meat', 3], ['hide', 1]], count: 20, angry: true,
  },
  zombie: {
    code: 3, name: 'ゾンビ', hp: 50, walk: 0.8, fast: 3.4, bite: 10, sight: 10,
    drops: [['iron_ore', 1]], night: true, monster: true,
  },
};

export const ANIMAL_BY_CODE = Object.fromEntries(Object.entries(ANIMALS).map(([k, d]) => [d.code, k]));

export const BITE_RANGE_PX = 14;
export const BITE_COOLDOWN_MS = 1000;
export const ZOMBIES_PER_PLAYER = 3;
export const ZOMBIE_CAP = 40;
export const ACTIVE_RANGE_TILES = 40; // 起きている人からこの距離までの動物だけ動かす（負荷対策）
export const RESPAWN_SEC = 120;        // 倒された動物が別の場所に現れるまで

/** 体の中心（当たり判定用） */
export function animalCenter(a) {
  return { x: a.x, y: a.y - 4 };
}
