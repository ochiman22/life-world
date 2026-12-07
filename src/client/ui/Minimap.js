// 右上のミニマップ（自分のまわり）と、全体の地図

import { TILE_SIZE, WORLD_TILES } from '../../shared/constants.js';
import { MAP_COLORS, MARK } from './mapColors.js';

const VIEW = 64; // ミニマップに映すマス数（縦横）

export class Minimap {
  /** @param {HTMLCanvasElement} canvas */
  constructor(canvas) {
    this.canvas = canvas;
    canvas.width = VIEW;
    canvas.height = VIEW;
    this.ctx = canvas.getContext('2d');
    this.image = this.ctx.createImageData(VIEW, VIEW);
  }

  /**
   * @param {import('../../shared/terrain.js').Terrain} terrain
   * @param {{x, y}} me 位置(px)
   * @param {Array<{x, y, sleeping}>} others
   */
  draw(terrain, me, others) {
    const cx = Math.floor(me.x / TILE_SIZE);
    const cy = Math.floor(me.y / TILE_SIZE);
    const left = cx - VIEW / 2;
    const top = cy - VIEW / 2;
    const d = this.image.data;
    for (let y = 0; y < VIEW; y++) {
      for (let x = 0; x < VIEW; x++) {
        const c = MAP_COLORS[terrain.tileAt(left + x, top + y)] || MAP_COLORS[0];
        const i = (y * VIEW + x) * 4;
        d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255;
      }
    }
    const dot = (tx, ty, color, r = 1) => {
      for (let y = ty - r + 1; y <= ty + r - 1; y++) {
        for (let x = tx - r + 1; x <= tx + r - 1; x++) {
          const px = x - left;
          const py = y - top;
          if (px < 0 || py < 0 || px >= VIEW || py >= VIEW) continue;
          const i = (py * VIEW + px) * 4;
          d[i] = color[0]; d[i + 1] = color[1]; d[i + 2] = color[2];
        }
      }
    };
    for (const o of terrain.outposts) dot(o.tx, o.ty, MARK.outpost, 2);
    for (const p of others) dot(Math.floor(p.x / TILE_SIZE), Math.floor(p.y / TILE_SIZE), p.sleeping ? MARK.sleeping : MARK.other);
    dot(cx, cy, MARK.meEdge, 2);
    dot(cx, cy, MARK.me);
    this.ctx.putImageData(this.image, 0, 0);
  }
}

export class WorldMap {
  /**
   * @param {{panel: HTMLElement, canvas: HTMLCanvasElement, button: HTMLElement, close: HTMLElement, caption: HTMLElement}} el
   */
  constructor(el) {
    this.el = el;
    this.provider = null; // () => ({terrain, me}) ワールド画面が設定する
    this.baseFor = null;  // 地形の絵を作ったときの地形（同じなら描き直さない）
    el.canvas.width = WORLD_TILES;
    el.canvas.height = WORLD_TILES;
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

  render() {
    const info = this.provider && this.provider();
    if (!info) return;
    const { terrain, me } = info;
    const ctx = this.el.canvas.getContext('2d');
    // 地形全体の絵は重いので、地形が変わったとき（ワールドが変わったとき）だけ作る
    if (this.baseFor !== terrain) {
      const img = ctx.createImageData(WORLD_TILES, WORLD_TILES);
      for (let y = 0; y < WORLD_TILES; y++) {
        for (let x = 0; x < WORLD_TILES; x++) {
          const c = MAP_COLORS[terrain.tileAt(x, y)] || MAP_COLORS[0];
          const i = (y * WORLD_TILES + x) * 4;
          img.data[i] = c[0]; img.data[i + 1] = c[1]; img.data[i + 2] = c[2]; img.data[i + 3] = 255;
        }
      }
      this.base = img;
      this.baseFor = terrain;
    }
    ctx.putImageData(this.base, 0, 0);
    // 拠点（旗）と自分
    for (const o of terrain.outposts) {
      ctx.fillStyle = '#2a170c';
      ctx.fillRect(o.tx - 3, o.ty - 3, 7, 7);
      ctx.fillStyle = '#e9c46a';
      ctx.fillRect(o.tx - 2, o.ty - 2, 5, 5);
    }
    const mx = Math.floor(me.x / TILE_SIZE);
    const my = Math.floor(me.y / TILE_SIZE);
    ctx.fillStyle = '#141414';
    ctx.fillRect(mx - 3, my - 3, 7, 7);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(mx - 2, my - 2, 5, 5);
    this.el.caption.textContent = `現在地 X ${mx}  Y ${my}`;
  }
}
