// LIFE WORLD 共通定数
// クライアントと将来のサーバーの両方から読み込む。値を変えると両方に影響する。

export const TILE_SIZE = 16;            // 1マスの大きさ(px)
export const CHUNK_TILES = 32;          // 1チャンク = 32x32マス（通信・保存・描画の単位）
export const CHUNK_PX = CHUNK_TILES * TILE_SIZE;
export const WORLD_CHUNKS = 8;          // 試作は 8x8チャンク。将来は大きくする
export const WORLD_TILES = CHUNK_TILES * WORLD_CHUNKS; // 256x256マス
export const WORLD_PX = WORLD_TILES * TILE_SIZE;

export const PLAYER_SPEED_TILES = 4.5;  // 歩く速さ（マス/秒）
export const RUN_MULTIPLIER = 1.75;     // 走ると何倍の速さか
export const PLAYER_RADIUS_PX = 5;      // 足元の当たり判定の半径
export const SPAWN_MARGIN_TILES = 16;   // ワールドの端からこのマス数より内側にスポーン

export const CHUNK_LOAD_RADIUS = 1;     // 周囲何チャンクを読み込むか
export const MAX_STEP_SEC = 0.1;        // 1回の更新で進める最大時間（タブ復帰時のワープ防止）
