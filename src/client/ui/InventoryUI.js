// 持ち物の画面と、アイテムを得たときのお知らせ表示

import { ITEMS, itemName } from '../../shared/items.js';
import { itemIconUrl } from './itemIcons.js';
import { isEquippable, WEAPON_SLOT } from '../../shared/inventory.js';

const HOTBAR_SIZE = 8;

const NOTICE_TEXT = {
  inv_full: '持ち物がいっぱいです',
  drank: '水を飲んだ',
  salt_water: '海の水はそのままでは飲めない（煮沸が必要）',
  not_hungry: 'お腹はいっぱいです',
  no_seed: '種がない（草むらを採集すると見つかることがある）',
  no_water: '水がない（川や湖で「くむ」）',
  watered: '水をやった',
  not_yours: '他の人が置いたものは壊せない',
  safe_zone: '安全地帯の中では攻撃できない',
  job_full: 'その職業は選べない（満員か準備中）',
  job_only: 'その職業の人しか作れない',
  no_ammo: '弾がない',
  no_fuel: '燃料がない（作業台で作れる）',
  cooked: '焼けた',
  not_weapon: '装備欄には武器か道具しか入らない',
  cant_place: 'ここには置けない（人が立っている）',
  boiled: '海水を煮沸して、飲み水にした',
  need_bench: '作業台の近くで作ろう',
  no_materials: '材料が足りない',
  unknown: '作れない',
  growing: '育っている。明日まで待とう',
};

export class InventoryUI {
  /**
   * @param {{button: HTMLElement, panel: HTMLElement, grid: HTMLElement, close: HTMLElement, toasts: HTMLElement}} el
   */
  constructor(el) {
    this.el = el;
    this.slots = [];
    this.onUse = null; // 枠をタップしたとき（食べ物なら食べる）
    this.selected = -1; // ホットバーで選んでいる枠（手に持っているもの）。-1 は素手
    this.weapon = null;  // 装備欄の武器 {id, n} か null
    this.picked = null;  // 持ち物画面で選んだ枠（null = なし、-1 = 装備欄）。次にタップした枠と入れ替える
    this.onMove = null;  // (a, b) => void  ワールド画面が設定する
    const toggle = (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.setOpen(el.panel.hidden);
    };
    el.button.addEventListener('pointerdown', toggle);
    el.close.addEventListener('pointerdown', toggle);
    el.panel.addEventListener('pointerdown', (e) => e.stopPropagation());
  }

  setOpen(open) {
    this.el.panel.hidden = !open;
    this.el.button.setAttribute('aria-expanded', String(open));
    this.picked = null;
    if (open) this.render();
  }

  /** @param {{slots: Array<{id, n}|null>}} inv */
  setInventory(inv) {
    this.slots = inv.slots;
    this.weapon = inv.weapon || null;
    this.updateBadge();
    this.renderHotbar();
    if (!this.el.panel.hidden) this.render();
  }

  /** 手に持っているアイテムのid（素手なら null） */
  get held() {
    const s = this.selected >= 0 ? this.slots[this.selected] : null;
    return s ? s.id : null;
  }

  /**
   * ホットバーの枠をタップしたとき：
   * ・別の枠 → その枠を手に持つ
   * ・選んでいる食べ物の枠 → 食べる
   * ・選んでいるそれ以外の枠 → 手放す（素手）
   */
  tapHotbar(i) {
    const s = this.slots[i];
    if (this.selected === i) {
      if (s && ITEMS[s.id] && ITEMS[s.id].food && this.onUse) this.onUse(i);
      else this.selected = -1;
    } else {
      this.selected = i;
    }
    this.renderSelection();
    if (this.onSelect) this.onSelect(this.selected);
  }

  renderSelection() {
    if (!this.hotCells) return;
    this.hotCells.forEach((cell, i) => cell.classList.toggle('sel', i === this.selected));
    if (this.el.heldLabel) {
      const id = this.held;
      this.el.heldLabel.textContent = id ? itemName(id) : '素手';
    }
  }

  /** 画面下のホットバー：持ち物の最初の8枠。タップで手に持つ */
  renderHotbar() {
    const bar = this.el.hotbar;
    if (!bar) return;
    if (!this.hotCells) {
      this.hotCells = [];
      for (let i = 0; i < HOTBAR_SIZE; i++) {
        const cell = document.createElement('div');
        cell.className = 'hot';
        cell.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          e.stopPropagation();
          this.tapHotbar(i);
        });
        bar.append(cell);
        this.hotCells.push(cell);
      }
    }
    this.hotCells.forEach((cell, i) => {
      const s = this.slots[i];
      const key = s ? s.id + ':' + s.n : '';
      if (cell.dataset.key === key) return;
      cell.dataset.key = key;
      cell.textContent = '';
      cell.classList.toggle('usable', !!(s && ITEMS[s.id] && ITEMS[s.id].food));
      cell.removeAttribute('aria-label');
      if (!s) return;
      const img = document.createElement('img');
      img.src = itemIconUrl(s.id);
      img.alt = itemName(s.id);
      const n = document.createElement('span');
      n.className = 'n';
      n.textContent = String(s.n);
      cell.setAttribute('aria-label', `${itemName(s.id)} ${s.n}個${ITEMS[s.id].food ? '（選んでもう一度タップで食べる）' : ''}`);
      cell.append(img, n);
    });
    this.renderSelection();
  }

  updateBadge() {
    const used = this.slots.filter(Boolean).length;
    this.el.button.dataset.count = used ? String(used) : '';
  }

  /** 1つの枠の見た目（中身のアイコンと数） */
  fillCell(cell, item) {
    cell.textContent = '';
    if (!item) return;
    const img = document.createElement('img');
    img.src = itemIconUrl(item.id);
    img.alt = itemName(item.id);
    cell.append(img);
    if (item.n > 1) {
      const n = document.createElement('span');
      n.className = 'n';
      n.textContent = String(item.n);
      cell.append(n);
    }
    cell.title = itemName(item.id);
  }

  /** 枠の中身（-1 は装備欄） */
  itemAt(i) {
    return i === WEAPON_SLOT ? this.weapon : this.slots[i];
  }

  /**
   * 持ち物画面で枠をタップ：
   * ・何も選んでいない → その枠を選ぶ（下に「食べる」「装備する」などが出る）
   * ・選んでいる枠をもう一度 → 選ぶのをやめる
   * ・別の枠 → 入れ替える（空いた枠なら移す。同じアイテムなら積み重ねる）
   */
  tapSlot(i) {
    if (this.picked === null) {
      if (this.itemAt(i)) this.picked = i;
    } else if (this.picked === i) {
      this.picked = null;
    } else {
      const from = this.picked;
      this.picked = null;
      if (this.onMove) this.onMove(from, i);
    }
    this.render();
  }

  render() {
    // 装備欄
    const eq = this.el.equip;
    if (eq) {
      eq.textContent = '';
      const cell = document.createElement('div');
      cell.className = 'slot weapon' + (this.picked === WEAPON_SLOT ? ' picked' : '');
      this.fillCell(cell, this.weapon);
      cell.setAttribute('role', 'button');
      cell.setAttribute('aria-label', this.weapon ? `装備：${itemName(this.weapon.id)}` : '装備欄（空）');
      cell.addEventListener('pointerdown', (e) => { e.preventDefault(); this.tapSlot(WEAPON_SLOT); });
      const label = document.createElement('div');
      label.className = 'equip-label';
      label.innerHTML = '';
      const t1 = document.createElement('b');
      t1.textContent = '武器（攻撃ボタンで使う）';
      const t2 = document.createElement('span');
      t2.textContent = this.weapon ? itemName(this.weapon.id) : '素手';
      label.append(t1, t2);
      eq.append(cell, label);
    }

    const grid = this.el.grid;
    grid.textContent = '';
    this.slots.forEach((s, index) => {
      const cell = document.createElement('div');
      cell.className = 'slot' + (index < HOTBAR_SIZE ? ' hb' : '') + (this.picked === index ? ' picked' : '');
      if (s && ITEMS[s.id] && ITEMS[s.id].food) cell.classList.add('usable');
      this.fillCell(cell, s);
      cell.setAttribute('role', 'button');
      cell.setAttribute('aria-label', s ? `${itemName(s.id)} ${s.n}個` : '空き');
      cell.addEventListener('pointerdown', (e) => { e.preventDefault(); this.tapSlot(index); });
      grid.append(cell);
    });
    this.renderActions();
  }

  /** 選んだ枠でできること（食べる・装備する・外す） */
  renderActions() {
    const bar = this.el.actions;
    if (!bar) return;
    bar.textContent = '';
    const i = this.picked;
    const item = i === null ? null : this.itemAt(i);
    const note = document.createElement('p');
    note.className = 'bagnote';
    if (!item) {
      note.textContent = '枠をタップして選び、別の枠をタップすると入れ替え。上の8枠は画面下のホットバー';
      bar.append(note);
      return;
    }
    note.textContent = `${itemName(item.id)}：別の枠をタップすると移動・入れ替え`;
    bar.append(note);
    const row = document.createElement('div');
    row.className = 'row';
    const add = (text, fn, primary = false) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'mbtn' + (primary ? ' primary' : '');
      b.textContent = text;
      b.addEventListener('click', fn);
      row.append(b);
    };
    if (i >= 0 && ITEMS[item.id].food && this.onUse) {
      add('食べる', () => { this.picked = null; this.onUse(i); this.render(); }, true);
    }
    if (i >= 0 && isEquippable(item.id)) {
      add('装備する', () => { this.picked = null; if (this.onMove) this.onMove(i, WEAPON_SLOT); this.render(); }, true);
    }
    if (i === WEAPON_SLOT) {
      const empty = this.slots.findIndex((x) => !x);
      if (empty >= 0) add('外す', () => { this.picked = null; if (this.onMove) this.onMove(WEAPON_SLOT, empty); this.render(); });
    }
    add('やめる', () => { this.picked = null; this.render(); });
    bar.append(row);
  }


  /** アイテムを得たときの小さな表示 */
  gain(id, n) {
    this.toast(`+${n} ${itemName(id)}`, itemIconUrl(id));
  }

  notice(code, item) {
    if (code === 'ate') {
      this.toast(`${itemName(item)}を食べた`, itemIconUrl(item));
      return;
    }
    if (code === 'planted') {
      this.toast(`${itemName(item)}をまいた`, itemIconUrl(item));
      return;
    }
    const warn = ['inv_full', 'not_hungry', 'no_seed', 'no_water', 'salt_water', 'not_yours', 'cant_place', 'need_bench', 'no_materials', 'safe_zone', 'job_full', 'job_only', 'no_ammo', 'no_fuel', 'not_weapon'].includes(code);
    this.toast(NOTICE_TEXT[code] || code, null, warn);
  }

  toast(text, icon, warn = false) {
    const t = document.createElement('div');
    t.className = 'toast' + (warn ? ' warn' : '');
    if (icon) {
      const img = document.createElement('img');
      img.src = icon;
      img.alt = '';
      t.append(img);
    }
    t.append(document.createTextNode(text));
    this.el.toasts.append(t);
    while (this.el.toasts.children.length > 4) this.el.toasts.firstChild.remove();
    setTimeout(() => t.classList.add('out'), 1400);
    setTimeout(() => t.remove(), 1900);
  }
}
