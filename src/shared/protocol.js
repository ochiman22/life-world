// 通信の取り決め（クライアントとサーバーで共通）
//
// クライアント → サーバー
//   { t: 'hello', v }              接続直後のあいさつ（v = プロトコルのバージョン）
//   { t: 'in', x, y }              移動入力（-1〜1）。変化したとき＋定期的に送る
//   { t: 'hb' }                    生存確認（何もしていないときも接続を保つ）
//
// サーバー → クライアント
//   { t: 'welcome', id, seed, you: {x, y, f, look}, n }   参加の受け付け
//   { t: 's', you: [x, y, f, m], p: [[id, x, y, f, m]...], enter: [{id, look}], leave: [id], n }
//        定期的な状態（近くのプレイヤーだけ）。f = 向き, m = 歩いているか(0/1), n = 接続人数
//   { t: 'full' }                  満員
//   { t: 'bad_version' }           バージョン違い（ページの再読み込みが必要）

export const PROTOCOL_VERSION = 1;
export const MAX_PLAYERS = 100;     // 1サーバーの上限（確定仕様）
export const TICK_RATE = 20;        // サーバーが位置を計算する回数（回/秒）
export const SNAPSHOT_RATE = 10;    // 状態を送る回数（回/秒）
export const VIEW_TILES = 40;       // この距離（マス）以内のプレイヤーだけ送る
export const INPUT_SEND_MS = 100;   // 入力を送る間隔の目安
export const HEARTBEAT_MS = 30000;  // 生存確認の間隔
export const MAX_MESSAGE_BYTES = 1024;
export const MAX_MESSAGES_PER_SEC = 40;

export const FACING_CODES = ['down', 'up', 'left', 'right'];

export function facingToCode(facing) {
  const i = FACING_CODES.indexOf(facing);
  return i < 0 ? 0 : i;
}

export function codeToFacing(code) {
  return FACING_CODES[code] || 'down';
}
