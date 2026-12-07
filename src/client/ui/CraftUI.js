// クラフト画面：レシピの一覧、材料のあり・なし、作業台が必要か

import { RECIPES, canAfford } from '../../shared/crafting.js';
import { ITEMS, itemName } from '../../shared/items.js';
import { countItem } from '../../shared/inventory.js';
import { itemIconUrl } from './itemIcons.js';
import { JOBS } from '../../shared/jobs.js';

export class CraftUI {
  /**
   * @param {{button: HTMLElement, panel: HTMLElement, list: HTMLElement, close: HTMLElement, bench: HTMLElement}} el
   */
  constructor(el) {
    this.el = el;
    this.onCraft = null;     // (recipeId) => void  ワールド画面が設定する
    this.provider = null;    // () => ({inv, nearBench})  ワールド画面が設定する
    this.job = null;         // 自分の職業（職業専用のレシピの判定）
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
    if (open) this.render();
  }

  /** 持ち物が変わったときに呼ぶ（開いていれば描き直す） */
  refresh() {
    if (!this.el.panel.hidden) this.render();
  }

  render() {
    const info = this.provider && this.provider();
    if (!info) return;
    const { inv, nearBench } = info;
    this.el.bench.textContent = nearBench ? '作業台の近くにいます' : '作業台から離れています（★は作業台の近くで作れます）';
    this.el.bench.dataset.near = nearBench ? '1' : '0';
    const list = this.el.list;
    list.textContent = '';
    // 自分の職業のレシピを先に、他の職業専用のレシピは最後に（作れない）
    const mine = (r) => !r.job || r.job === this.job;
    const sorted = [...RECIPES.filter((r) => r.job && mine(r)), ...RECIPES.filter((r) => !r.job), ...RECIPES.filter((r) => !mine(r))];
    for (const r of sorted) {
      const row = document.createElement('div');
      row.className = 'recipe';
      const locked = !mine(r);
      if (locked) row.classList.add('locked');
      const ok = !locked && canAfford(inv, r) && (!r.bench || nearBench);

      const icon = document.createElement('img');
      icon.src = itemIconUrl(r.out[0]);
      icon.alt = '';
      const body = document.createElement('div');
      body.className = 'rbody';
      const name = document.createElement('div');
      name.className = 'rname';
      name.textContent = `${r.bench ? '★ ' : ''}${itemName(r.out[0])}${r.out[1] > 1 ? ` ×${r.out[1]}` : ''}`;
      const need = document.createElement('div');
      need.className = 'rneed';
      for (const [id, n] of r.need) {
        const have = countItem(inv, id);
        const chip = document.createElement('span');
        chip.className = have >= n ? 'have' : 'lack';
        chip.textContent = `${itemName(id)} ${have}/${n}`;
        need.append(chip);
      }
      const hint = document.createElement('div');
      hint.className = 'rhint';
      hint.textContent = locked ? `${JOBS[r.job].name}だけが作れる` : describe(r.out[0]);
      body.append(name, need, hint);

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'mbtn primary';
      btn.textContent = '作る';
      btn.disabled = !ok;
      btn.addEventListener('click', () => {
        if (this.onCraft) this.onCraft(r.id);
      });
      row.append(icon, body, btn);
      list.append(row);
    }
  }
}

/** アイテムの使い道（ひとこと） */
function describe(id) {
  const d = ITEMS[id];
  if (!d) return '';
  const text = {
    hoe: '手に持つと草地を耕せる',
    knife: '手に持って攻撃すると強い（ダメージ22）',
    axe: '手に持つと木材が2倍取れる',
    pickaxe: '手に持つと石が2倍取れる',
    watering_can: '手に持って水をくむと、1回で水5つ',
    bowl: '手に持つと海水をくめる（焚き火で煮沸すると水）',
    workbench: '置くと、近くで★のものが作れる',
    campfire: '置いて、海水を持って押すと煮沸できる',
    wood_floor: '置ける床',
    wood_wall: '置ける壁（通れない）',
    stone_wall: '置ける丈夫な壁（通れない）',
    door: '置ける扉（通れる。鍵は今後）',
    fuel: '車の燃料（1つで約90秒走れる）',
    rifle: '手に持って攻撃ボタンで撃つ（8マス先まで・ダメージ30・弾を使う）',
    ammo: '猟銃の弾',
    grenade_launcher: '撃つと当たった所で爆発する（まわりにダメージ40）',
    grenade: 'グレネードランチャーの弾',
    bicycle: '手に持つと乗れる（1.8倍の速さ・疲れない）',
    car: '手に持つと乗れる（2.8倍の速さ・燃料を使う）',
  };
  return text[id] || '';
}
