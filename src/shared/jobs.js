// 職業（生まれるたびに選ぶ。その人生のあいだは変えられない）
//
// ・生きるための基本（採集・畑・建築・攻撃）は全員ができる。職業は「得意」と、のちに「専用のクラフト」がつく
// ・キラーと警官は1サーバーの人数に上限がある（世界にいるキャラ＝起きている人＋眠っている体で数える）
// ・数値はすべて仮の値

export const JOBS = {
  citizen: {
    name: '市民', ready: true,
    desc: 'お腹と喉が少し減りにくい（15%）',
  },
  farmer: {
    name: '農家', ready: true,
    desc: '収穫が2倍、種も1つ多く戻る（のちに田んぼ）',
  },
  killer: {
    name: 'キラー', ready: true, cap: 10,
    desc: '攻撃力1.5倍。罪を犯しても、犯罪者の札は警官にしか見えない',
  },
  police: {
    name: '警官', ready: true, cap: 10,
    desc: '犯罪者への攻撃力1.5倍。キラーの札も見える（のちに逮捕・刑務所）',
  },
  hunter: {
    name: 'ハンター', ready: true,
    desc: '銃・弾・グレネードランチャーを作れる。銃のダメージ1.25倍、弾が減りにくい、獲物の肉+1',
  },
  inventor: {
    name: '発明家', ready: true,
    desc: '自転車・車を作れる。自分の車は燃料が2倍もつ',
  },
};

export const JOB_IDS = Object.keys(JOBS);

/** 市民はお腹と喉の減りが遅い */
export const CITIZEN_DRAIN = 0.85;
export const KILLER_DAMAGE = 1.5;
export const POLICE_VS_CRIMINAL = 1.5;

/** 職業ごとの今の人数 */
export function countJobs(players) {
  const n = {};
  for (const p of players) if (p.job) n[p.job] = (n[p.job] || 0) + 1;
  return n;
}

/** 選べるか（準備中・上限） */
export function canPickJob(job, counts) {
  const def = JOBS[job];
  if (!def || !def.ready) return false;
  return !def.cap || (counts[job] || 0) < def.cap;
}

/** 選択画面に送る形：[[id, 今の人数, 上限 or 0], ...] */
export function jobBoard(players) {
  const n = countJobs(players);
  return JOB_IDS.map((id) => [id, n[id] || 0, JOBS[id].cap || 0]);
}

/** 攻撃の倍率 */
export function jobDamageMultiplier(attackerJob, targetIsCriminal) {
  let m = 1;
  if (attackerJob === 'killer') m *= KILLER_DAMAGE;
  if (attackerJob === 'police' && targetIsCriminal) m *= POLICE_VS_CRIMINAL;
  return m;
}

/**
 * 犯罪者の札が見えるか
 * @param {object} target 札を持つかもしれない人
 * @param {object} viewer 見る人
 */
export function tagVisibleTo(target, viewer, nowMs) {
  if ((target.criminalUntil || 0) <= nowMs) return false;
  if (!target.crimeHidden) return true;
  return viewer === target || viewer.job === 'police';
}
