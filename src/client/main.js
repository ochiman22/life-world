// LIFE WORLD クライアントの起動処理

import { InputController } from './input/InputController.js';
import { WorldScene } from './scenes/WorldScene.js';
import { JobUI } from './ui/JobUI.js';
import { Sound } from './audio/Sound.js';
import { resolveServerUrl } from './config.js';
import { InventoryUI } from './ui/InventoryUI.js';
import { LifeUI } from './ui/LifeUI.js';
import { AccountUI } from './ui/AccountUI.js';
import { Minimap, WorldMap } from './ui/Minimap.js';
import { CraftUI } from './ui/CraftUI.js';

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
    document.getElementById('run'),
  );
  const invUI = new InventoryUI({
    button: document.getElementById('bagBtn'),
    panel: document.getElementById('bag'),
    grid: document.getElementById('bagGrid'),
    equip: document.getElementById('bagEquip'),
    actions: document.getElementById('bagActions'),
    close: document.getElementById('bagClose'),
    toasts: document.getElementById('toasts'),
    hotbar: document.getElementById('hotbar'),
    heldLabel: document.getElementById('held'),
  });
  const craftUI = new CraftUI({
    button: document.getElementById('craftBtn'),
    panel: document.getElementById('craft'),
    list: document.getElementById('craftList'),
    close: document.getElementById('craftClose'),
    bench: document.getElementById('craftBench'),
  });
  const minimap = new Minimap(document.getElementById('minimap'));
  const worldMap = new WorldMap({
    panel: document.getElementById('worldMap'),
    canvas: document.getElementById('worldMapCanvas'),
    button: document.getElementById('mapBtn'),
    close: document.getElementById('worldMapClose'),
    caption: document.getElementById('worldMapCaption'),
  });

  const lifeUI = new LifeUI({
    hp: document.getElementById('barHp'),
    food: document.getElementById('barFood'),
    water: document.getElementById('barWater'),
    stamina: document.getElementById('barStamina'),
    death: document.getElementById('death'),
    cause: document.getElementById('deathCause'),
    lived: document.getElementById('deathLived'),
    respawn: document.getElementById('respawn'),
  });

  new AccountUI({
    button: document.getElementById('menuBtn'),
    panel: document.getElementById('menu'),
    close: document.getElementById('menuClose'),
    code: document.getElementById('tokenCode'),
    show: document.getElementById('tokenShow'),
    copy: document.getElementById('tokenCopy'),
    input: document.getElementById('tokenInput'),
    apply: document.getElementById('tokenApply'),
    message: document.getElementById('menuMsg'),
  });

  // 画面の実際のピクセル（iPhoneなら1ポイント=3ピクセル）で描く。
  // こうすると、絵の1ドットを画面の2〜3ピクセルで描けるので、細かく遠目の表示ができる
  const dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
  const deviceSize = () => [Math.round(window.innerWidth * dpr), Math.round(window.innerHeight * dpr)];
  const [w0, h0] = deviceSize();
  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: 'game',
    backgroundColor: '#14210f',
    pixelArt: true,
    roundPixels: true,
    scale: {
      mode: Phaser.Scale.NONE,
      width: w0,
      height: h0,
      zoom: 1 / dpr, // 表示上の大きさは画面と同じ（CSSでも100%に固定している）
    },
    scene: [],
  });
  let resizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      const [w, h] = deviceSize();
      game.scale.resize(w, h);
    }, 100);
  });
  // 音（BGM・効果音）。メニューでオン・オフ
  const sound = new Sound();
  const soundButtons = [['bgmToggle', 'bgm', (v) => sound.setBgm(v)], ['seToggle', 'se', (v) => sound.setSe(v)]];
  for (const [id, key, set] of soundButtons) {
    const btn = document.getElementById(id);
    if (!btn) continue;
    const show = () => {
      btn.textContent = sound.settings[key] ? 'オン' : 'オフ';
      btn.setAttribute('aria-pressed', String(sound.settings[key]));
      btn.classList.toggle('primary', sound.settings[key]);
    };
    show();
    btn.addEventListener('click', () => { set(!sound.settings[key]); show(); });
  }

  const jobUI = new JobUI({
    panel: document.getElementById('jobPick'),
    list: document.getElementById('jobList'),
    label: document.getElementById('jobName'),
  }, () => {}); // 選んだときの処理は WorldScene がつなぐ

  game.scene.add('World', WorldScene, true, {
    jobUI,
    sound,
    controls,
    ui: {
      coords: document.getElementById('coords'),
      status: document.getElementById('status'),
      act: document.getElementById('act'),
      place: document.getElementById('place'),
      clock: document.getElementById('clock'),
      hurt: document.getElementById('hurt'),
      tags: document.getElementById('tags'),
      run: document.getElementById('run'),
      attackBtn: document.getElementById('attack'),
      night: document.getElementById('night'),
      minimap,
      worldMap,
    },
    invUI,
    craftUI,
    lifeUI,
    dpr,
    serverUrl: resolveServerUrl(),
  });

  // iOS Safari のピンチ拡大・ダブルタップ拡大を止める
  document.addEventListener('gesturestart', (e) => e.preventDefault());
  document.addEventListener('dblclick', (e) => e.preventDefault());

  // 操作説明は少したったら消す
  setTimeout(() => document.getElementById('help').classList.add('fade'), 5000);
}

start();
