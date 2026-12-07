// ゲーム内の時間（全サーバー共通）
// 現実の時刻からそのまま計算するので、サーバーを増やしても全員が同じ時刻・同じ日になる。
// ゲーム内の1日 = 現実の48分（現実の30倍）。0:00始まり。

export const DAY_REAL_MS = 48 * 60 * 1000;
export const TIME_SCALE = (24 * 60 * 60 * 1000) / DAY_REAL_MS; // 30倍

/** 現実の時刻(ms)から、ゲーム内の日付と時刻 */
export function gameClock(realMs) {
  const day = Math.floor(realMs / DAY_REAL_MS);
  const frac = (realMs - day * DAY_REAL_MS) / DAY_REAL_MS; // 0〜1（0:00からの割合）
  const minutes = Math.floor(frac * 24 * 60);
  return { day, hour: Math.floor(minutes / 60), minute: minutes % 60, frac };
}

/**
 * 暗さ（0 = 昼、1 = 真夜中）
 * 夜 22:00〜4:00、夕方 20:00〜22:00 に暗くなり、明け方 4:00〜6:00 に明るくなる
 * → 昼の明るさは現実の約36分、暗い夜は約12分
 */
export function darkness(frac) {
  const h = frac * 24;
  if (h >= 22 || h < 4) return 1;
  if (h >= 20) return smooth((h - 20) / 2);
  if (h < 6) return 1 - smooth((h - 4) / 2);
  return 0;
}

function smooth(t) {
  return t * t * (3 - 2 * t);
}

export function phaseName(hour) {
  if (hour >= 4 && hour < 6) return '明け方';
  if (hour >= 6 && hour < 11) return '朝';
  if (hour >= 11 && hour < 16) return '昼';
  if (hour >= 16 && hour < 20) return '夕方';
  return '夜';
}
