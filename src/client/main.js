// LIFE WORLD クライアントの起動処理

import { InputController } from './input/InputController.js';
import { WorldScene } from './scenes/WorldScene.js';
import { resolveServerUrl } from './config.js';
import { InventoryUI } from './ui/InventoryUI.js';
import { LifeUI } from './ui/LifeUI.js';

function start() {
  const errorBox = document.getElementById('error');
  if (typeof Phaser === 'undefined') {
    errorBox.textContent = 'ゲームエンジンを読み込めませんでした。通信状態を確認して、ページを再読み込みしてください。';
    errorBox.hidden = false;
    return;
  }

  const controls = new InputController(
    document.getElementById('touch'),
    document.getElementById('stick'),
    document.getElementById('knob'),
    document.getElementById('act'),
  );
  const invUI = new InventoryUI({
    button: document.getElementById('bagBtn'),
    panel: document.getElementById('bag'),
    grid: document.getElementById('bagGrid'),
    close: document.getElementById('bagClose'),
    toasts: document.getElementById('toasts'),
  });

  const lifeUI = new LifeUI({
    hp: document.getElementById('barHp'),
    food: document.getElementById('barFood'),
    water: document.getElementById('barWater'),
    death: document.getElementById('death'),
    cause: document.getElementById('deathCause'),
    lived: document.getElementById('deathLived'),
    respawn: document.getElementById('respawn'),
  });

  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: 'game',
    backgroundColor: '#14210f',
    pixelArt: true,
    roundPixels: true,
    scale: {
      mode: Phaser.Scale.RESIZE,
      width: window.innerWidth,
      height: window.innerHeight,
    },
    scene: [],
  });
  game.scene.add('World', WorldScene, true, {
    controls,
    ui: {
      coords: document.getElementById('coords'),
      status: document.getElementById('status'),
      act: document.getElementById('act'),
    },
    invUI,
    lifeUI,
    serverUrl: resolveServerUrl(),
  });

  // iOS Safari のピンチ拡大・ダブルタップ拡大を止める
  document.addEventListener('gesturestart', (e) => e.preventDefault());
  document.addEventListener('dblclick', (e) => e.preventDefault());

  // 操作説明は少したったら消す
  setTimeout(() => document.getElementById('help').classList.add('fade'), 5000);
}

start();
