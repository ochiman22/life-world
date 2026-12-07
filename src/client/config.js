// クライアントの設定

// GitHub Pages 版（*.github.io）から接続するゲームサーバー。
// Render にサーバーを公開したら、そのURLを wss://〜/ws の形でここに書く。空ならオフライン（1人用）で動く。
export const PUBLIC_SERVER_URL = 'wss://life-world-uhjt.onrender.com/ws';

// ゲーム画面とサーバーが同じ場所にあるホスト（ここで開いたら、そのホストの /ws に接続する）
const SAME_HOST_SUFFIXES = ['onrender.com', 'localhost', '127.0.0.1'];

/** 接続先のURLを決める。null ならオフラインで遊ぶ */
export function resolveServerUrl(loc = window.location) {
  if (loc.hostname.endsWith('github.io')) return PUBLIC_SERVER_URL || null;
  if (SAME_HOST_SUFFIXES.some((h) => loc.hostname === h || loc.hostname.endsWith('.' + h))) {
    return (loc.protocol === 'https:' ? 'wss://' : 'ws://') + loc.host + '/ws';
  }
  return null;
}
