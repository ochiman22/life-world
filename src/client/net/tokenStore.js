// 端末に保存する「鍵」（ログイン用）
// 鍵があれば自動でログインし、続きから遊べる。鍵は「引き継ぎコード」として別の端末に移せる。
// 保存できない環境（プライベートブラウズなど）では、その場限りで動く。

const KEY = 'lifeworld.token';
export const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

let memory = null;

export function loadToken() {
  try {
    const t = localStorage.getItem(KEY);
    if (t && TOKEN_RE.test(t)) return t;
  } catch { /* 保存できない環境 */ }
  return memory;
}

export function saveToken(token) {
  memory = token;
  try { localStorage.setItem(KEY, token); } catch { /* 保存できない環境 */ }
}
