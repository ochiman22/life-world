// 通信の取り決め（クライアントとサーバーで共通）
//
// クライアント → サーバー
//   { t: 'hello', v, token? }      接続直後のあいさつ（v = プロトコルのバージョン、token = 端末に保存した鍵）
//   { t: 'in', x, y, r?, px?, py? } 移動入力（-1〜1）。r=1 は走る。止まったときは画面の位置 px, py も送る
//   { t: 'hb' }                    生存確認（何もしていないときも接続を保つ）
//   { t: 'act', s }                行動ボタン（s = 手に持っている枠の番号。-1 は素手）。位置と向きはサーバーの値を使う
//   { t: 'craft', r }              クラフト（r = レシピのid）
//   { t: 'atk', s, tg?, f? }       攻撃（s = 手に持っている枠。tg = 画面で狙った相手のid、f = 画面での向き）
//                                  サーバーは tg が通信の遅れの分まで近ければ当たりにする（走りながらでも当たるように）
//   { t: 'use', i }                持ち物の i 番目を使う（食べる）
//   { t: 'job', j }                職業を選ぶ（生まれてすぐ・まだ選んでいないときだけ）
//   { t: 'mv', a, b }              持ち物の枠 a を枠 b へ（入れ替え・積み重ね）。-1 は装備欄（武器）
//   { t: 'hold', s }               ホットバーで選んだ枠（乗り物を持っていると乗っている）
//   { t: 'respawn' }               死亡後、新しい人生を始める
//
// サーバー → クライアント
//   { t: 'token', token }          新しい鍵（初めての端末・鍵が見つからないとき）。端末に保存する
//   { t: 'kicked' }                別の画面・端末で同じアカウントが接続したので、この接続を切る
//   { t: 'welcome', id, seed, you: {x, y, f, look}, n, tiles: [[x, y, v]...], crops: [[x, y, 作物, 段階, 水]...], now, inv }   参加の受け付け
//        tiles = 生成時から変わったマス, inv = 持ち物, job = 職業（null なら選択画面）, jobs = [[職業, 人数, 上限]...]
//   { t: 's', you: [x, y, f, m], st: [体力, 空腹, 水分], p: [[id, x, y, f, m, z]...], enter: [{id, look}], leave: [id], n }
//        定期的な状態（近くのプレイヤーだけ）。f = 向き, m = 歩いているか(0/1), z = 眠っているか(0/1), k = 犯罪者か(0/1), n = 接続人数
//        you[4] = 乗っている乗り物（0=なし 1=自転車 2=車）
//        a = 近くの動物 [[id, 種類, x, y, 向き(0=左 1=右), 動いているか]...]（種類は animals.js の code）
//        p の各行は [id, x, y, f, m, z, k, v]（v = 乗り物）。k は見る人ごとに違う（キラーの札は警官にしか見えない）
//        自分が犯罪者なら cr = 1（全員に見える）か 2（警官にしか見えない）
//   { t: 'job', j }                職業が決まった
//   { t: 'jobs', b }               選択画面の人数（選べなかったとき）
//   { t: 'tile', x, y, v }         マスが変わった（採集・再生・耕す）。全員に送る
//   { t: 'shot', by, x1, y1, x2, y2, b }  銃を撃った（弾の線。b=1 は爆発）。全員に送る
//   { t: 'hit', id, by, d }        攻撃が当たった（id = 当たった人、by = 攻撃した人、d = ダメージ）。全員に送る
//   { t: 'crop', x, y, c }         作物が変わった（c = [作物, 段階, 水やり済み] か 0=なし）。全員に送る
//   { t: 'inv', s, w }             持ち物が変わった（本人だけ）。w = 装備欄の武器 [id, 数] か 0
//   { t: 'gain', i, n }            アイテムを得た（表示用）
//   { t: 'notice', c, i? }         お知らせ（c = 'inv_full' 'drank' 'salt_water' 'ate' 'not_hungry' 'no_seed' 'no_water' 'planted' 'watered' 'growing'
//                                  'not_yours' 'cant_place' 'boiled' 'need_bench' 'no_materials' 'safe_zone' 'job_full' 'job_only' 'no_ammo' 'no_fuel' 'cooked' 'not_weapon'）
//   { t: 'dead', cause, lived }    死亡した（cause = 死因, lived = 生きた秒数）。持ち物はすべて失われる
//   { t: 'full' }                  満員
//   { t: 'bad_version' }           バージョン違い（ページの再読み込みが必要）

export const PROTOCOL_VERSION = 11;
export const MAX_PLAYERS = 100;     // 1サーバーの上限（確定仕様）
export const TICK_RATE = 20;        // サーバーが位置を計算する回数（回/秒）
export const SNAPSHOT_RATE = 10;    // 状態を送る回数（回/秒）
export const VIEW_TILES = 56;       // この距離（マス）以内のプレイヤーだけ送る（遠目の表示に合わせて広め）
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
