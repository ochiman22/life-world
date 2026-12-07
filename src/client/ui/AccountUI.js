// メニュー：引き継ぎコード（別の端末で続きから遊ぶため）
// コードは端末に保存した「鍵」そのもの。他人に知られると、そのキャラを操作されてしまう。

import { loadToken, saveToken, TOKEN_RE } from '../net/tokenStore.js';

export class AccountUI {
  /**
   * @param {{button, panel, close, code, show, copy, input, apply, message}} el
   */
  constructor(el) {
    this.el = el;
    this.confirming = false;
    const stop = (e) => e.stopPropagation();
    el.panel.addEventListener('pointerdown', stop);
    el.button.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      stop(e);
      this.setOpen(el.panel.hidden);
    });
    el.close.addEventListener('click', () => this.setOpen(false));
    el.show.addEventListener('click', () => this.toggleCode());
    el.copy.addEventListener('click', () => this.copy());
    el.apply.addEventListener('click', () => this.apply());
    el.input.addEventListener('input', () => { this.confirming = false; this.say(''); this.el.apply.textContent = '引き継ぐ'; });
  }

  setOpen(open) {
    this.el.panel.hidden = !open;
    this.el.button.setAttribute('aria-expanded', String(open));
    if (open) {
      this.el.code.textContent = '●●●●●●●●●●●●';
      this.el.code.dataset.shown = '';
      this.el.show.textContent = '表示する';
      this.say(loadToken() ? '' : 'まだコードがありません（サーバーに接続すると作られます）');
    }
  }

  toggleCode() {
    const token = loadToken();
    if (!token) return;
    const shown = this.el.code.dataset.shown === '1';
    this.el.code.textContent = shown ? '●●●●●●●●●●●●' : token;
    this.el.code.dataset.shown = shown ? '' : '1';
    this.el.show.textContent = shown ? '表示する' : '隠す';
  }

  async copy() {
    const token = loadToken();
    if (!token) return;
    try {
      await navigator.clipboard.writeText(token);
      this.say('コピーしました。他の人には教えないでください');
    } catch {
      // コピーできない環境：表示して、長押しで選んでもらう
      if (this.el.code.dataset.shown !== '1') this.toggleCode();
      this.say('コピーできませんでした。表示したコードを長押しで選んでコピーしてください');
    }
  }

  /** 別の端末のコードを入れて、そのアカウントに切り替える（2回押しで実行） */
  apply() {
    const code = this.el.input.value.trim();
    if (!TOKEN_RE.test(code)) {
      this.say('コードの形が正しくありません（43文字）');
      return;
    }
    if (code === loadToken()) {
      this.say('今使っているコードと同じです');
      return;
    }
    if (!this.confirming) {
      this.confirming = true;
      this.el.apply.textContent = 'もう一度押して切り替える';
      this.say('切り替えると、今のキャラはこの端末から操作できなくなります。今の引き継ぎコードを控えてから切り替えてください');
      return;
    }
    saveToken(code);
    location.reload();
  }

  say(text) {
    this.el.message.textContent = text;
  }
}
