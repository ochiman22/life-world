// 操作入力（スマホのタッチスティック ＋ PCのキーボード）
// 画面のどこを触っても、その場所にスティックが出る方式。

const STICK_RADIUS = 48; // スティックを倒しきる距離(px)

const ACTION_KEYS = new Set(['Space', 'KeyE', 'Enter']);
const RUN_KEYS = new Set(['ShiftLeft', 'ShiftRight']);

const KEY_DIRS = {
  ArrowUp: [0, -1], KeyW: [0, -1],
  ArrowDown: [0, 1], KeyS: [0, 1],
  ArrowLeft: [-1, 0], KeyA: [-1, 0],
  ArrowRight: [1, 0], KeyD: [1, 0],
};

export class InputController {
  /**
   * @param {HTMLElement} touchLayer タッチを受け取る透明な層
   * @param {HTMLElement} stick スティックの土台
   * @param {HTMLElement} knob スティックのつまみ
   */
  constructor(touchLayer, stick, knob, actionButton = null, runButton = null) {
    this.touchLayer = touchLayer;
    this.runButton = runButton;
    this.runToggle = false; // 走るボタン：押すたびに 走る／歩く を切り替える
    this.runKeys = new Set();
    this.actionButton = actionButton;
    this.actionKeys = new Set();
    this.actionTouch = false;
    this.stick = stick;
    this.knob = knob;
    this.keys = new Set();
    this.pointerId = null;
    this.origin = { x: 0, y: 0 };
    this.touchVec = { x: 0, y: 0 };
    this.usedTouch = false;

    this.onKeyDown = (e) => {
      if (KEY_DIRS[e.code]) { this.keys.add(e.code); e.preventDefault(); }
      if (ACTION_KEYS.has(e.code)) { this.actionKeys.add(e.code); e.preventDefault(); }
      if (RUN_KEYS.has(e.code)) this.runKeys.add(e.code);
    };
    this.onKeyUp = (e) => { this.keys.delete(e.code); this.actionKeys.delete(e.code); this.runKeys.delete(e.code); };
    this.onRunDown = (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.runToggle = !this.runToggle;
      runButton.classList.toggle('on', this.runToggle);
      runButton.setAttribute('aria-pressed', String(this.runToggle));
    };
    if (runButton) runButton.addEventListener('pointerdown', this.onRunDown);
    this.onBlur = () => { this.keys.clear(); this.actionKeys.clear(); this.actionTouch = false; this.release(); };
    // 採集ボタン（押している間、くり返し採集する）
    this.onActDown = (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.actionTouch = true;
      try { actionButton.setPointerCapture(e.pointerId); } catch { /* 古いブラウザ */ }
      actionButton.classList.add('pressed');
    };
    this.onActUp = () => {
      this.actionTouch = false;
      actionButton.classList.remove('pressed');
    };
    if (actionButton) {
      actionButton.addEventListener('pointerdown', this.onActDown);
      actionButton.addEventListener('pointerup', this.onActUp);
      actionButton.addEventListener('pointercancel', this.onActUp);
    }
    this.onDown = (e) => this.handleDown(e);
    this.onMove = (e) => this.handleMove(e);
    this.onUp = (e) => { if (e.pointerId === this.pointerId) this.release(); };

    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    touchLayer.addEventListener('pointerdown', this.onDown);
    touchLayer.addEventListener('pointermove', this.onMove);
    touchLayer.addEventListener('pointerup', this.onUp);
    touchLayer.addEventListener('pointercancel', this.onUp);
  }

  handleDown(e) {
    if (this.pointerId !== null) return; // 2本目の指は無視
    e.preventDefault();
    this.pointerId = e.pointerId;
    this.usedTouch = true;
    try { this.touchLayer.setPointerCapture(e.pointerId); } catch { /* 古いブラウザ */ }
    this.origin = { x: e.clientX, y: e.clientY };
    this.touchVec = { x: 0, y: 0 };
    this.stick.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
    this.knob.style.transform = 'translate(0px, 0px)';
    this.stick.classList.add('on');
  }

  handleMove(e) {
    if (e.pointerId !== this.pointerId) return;
    e.preventDefault();
    let dx = e.clientX - this.origin.x;
    let dy = e.clientY - this.origin.y;
    const len = Math.hypot(dx, dy);
    if (len > STICK_RADIUS) {
      dx = (dx / len) * STICK_RADIUS;
      dy = (dy / len) * STICK_RADIUS;
    }
    this.touchVec = { x: dx / STICK_RADIUS, y: dy / STICK_RADIUS };
    this.knob.style.transform = `translate(${dx}px, ${dy}px)`;
  }

  release() {
    this.pointerId = null;
    this.touchVec = { x: 0, y: 0 };
    this.stick.classList.remove('on');
  }

  /** 走りたいか（走るボタンがオン、または Shift を押している） */
  get runHeld() {
    return this.runToggle || this.runKeys.size > 0;
  }

  /** 採集ボタン（またはキー）が押されているか */
  get actionHeld() {
    return this.actionTouch || this.actionKeys.size > 0;
  }

  /** 現在の入力ベクトル（-1〜1） */
  getVector() {
    if (this.pointerId !== null) return { ...this.touchVec };
    let x = 0;
    let y = 0;
    for (const code of this.keys) {
      x += KEY_DIRS[code][0];
      y += KEY_DIRS[code][1];
    }
    return { x: Math.sign(x), y: Math.sign(y) };
  }

  destroy() {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    this.touchLayer.removeEventListener('pointerdown', this.onDown);
    this.touchLayer.removeEventListener('pointermove', this.onMove);
    this.touchLayer.removeEventListener('pointerup', this.onUp);
    this.touchLayer.removeEventListener('pointercancel', this.onUp);
    if (this.actionButton) {
      this.actionButton.removeEventListener('pointerdown', this.onActDown);
      this.actionButton.removeEventListener('pointerup', this.onActUp);
      this.actionButton.removeEventListener('pointercancel', this.onActUp);
    }
  }
}
