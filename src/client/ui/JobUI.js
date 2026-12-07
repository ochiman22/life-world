// 職業の選択画面（生まれてすぐ）と、左上の職業名
import { JOBS } from '../../shared/jobs.js';

export class JobUI {
  /**
   * @param {{panel: HTMLElement, list: HTMLElement, label: HTMLElement}} el
   * @param {(job: string) => void} onPick
   */
  constructor(el, onPick) {
    this.el = el;
    this.onPick = onPick;
    this.waiting = false;
  }

  /** 選択画面を出す。board = [[職業, 人数, 上限]...] */
  open(board) {
    this.waiting = false;
    this.render(board);
    this.el.panel.hidden = false;
  }

  /** 人数だけ更新（選べなかったとき） */
  update(board) {
    this.waiting = false;
    this.render(board);
  }

  close() {
    this.el.panel.hidden = true;
  }

  get isOpen() {
    return !this.el.panel.hidden;
  }

  render(board) {
    const counts = new Map((board || []).map(([id, n, cap]) => [id, { n, cap }]));
    this.el.list.replaceChildren();
    for (const [id, def] of Object.entries(JOBS)) {
      const c = counts.get(id) || { n: 0, cap: def.cap || 0 };
      const full = !!c.cap && c.n >= c.cap;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'job';
      btn.disabled = !def.ready || full;
      const head = document.createElement('strong');
      head.textContent = def.name;
      const note = document.createElement('span');
      note.className = 'jobcount';
      if (!def.ready) note.textContent = '準備中';
      else if (c.cap) note.textContent = full ? `満員（${c.n}/${c.cap}）` : `${c.n}/${c.cap}人`;
      const desc = document.createElement('p');
      desc.textContent = def.desc;
      btn.append(head, note, desc);
      btn.addEventListener('click', () => {
        if (this.waiting || btn.disabled) return;
        this.waiting = true;
        this.onPick(id);
      });
      this.el.list.append(btn);
    }
  }

  /** 左上の職業名 */
  setJob(job) {
    const def = JOBS[job];
    this.el.label.textContent = def ? def.name : '';
    this.el.label.hidden = !def;
  }
}
