# LIFE WORLD

自由に人生を生きる、2D見下ろし型のオンラインサンドボックス。

## 現在のバージョン：試作 v0.1（第1期 ②「スポーンと移動」）

- ランダムな場所にスポーンする
- 外見（肌・髪型・髪色・服の色）がランダムに生成される
- スマホは画面をドラッグ、PCは WASD・矢印キーで歩ける（4方向の歩きアニメーション）
- カメラがキャラを追いかける。ワールドの端より外には出られない
- 地面は32×32マスのチャンク単位で、近くだけ読み込む（256×256マスの草原）

## ファイル構成

```
life-world/
├─ index.html                     画面の土台（ここを開くとゲームが始まる）
├─ README.md                      この説明
├─ src/
│  ├─ shared/                     クライアントと将来のサーバーで共通のロジック
│  │  ├─ constants.js             マスの大きさ・ワールドの広さ・歩く速さなど
│  │  ├─ random.js                シード付き乱数・地形用ノイズ
│  │  ├─ movement.js              移動の計算（速度制限・ワールド外に出ない）
│  │  ├─ spawn.js                 スポーン地点の決定
│  │  └─ appearance.js            外見のランダム生成
│  └─ client/                     ブラウザ側
│     ├─ main.js                  起動処理
│     ├─ scenes/WorldScene.js     ワールド画面（移動・カメラ・アニメーション）
│     ├─ world/ChunkRenderer.js   チャンクの読み込みと破棄
│     ├─ world/groundPainter.js   地面のピクセルアート描画
│     ├─ player/characterTextures.js  キャラのピクセルアート生成
│     └─ input/InputController.js タッチスティックとキーボード
└─ tests/shared.test.mjs          共通ロジックのテスト（node --test tests/shared.test.mjs）
```

`server/`（Colyseus のゲームサーバー）は、第1期 ③「マルチプレイの基礎」で追加します。

## 使っている技術

- ゲームエンジン：Phaser 4.1.0（CDNから読み込むので、インストール不要）
- 言語：JavaScript（ES Modules）。ビルド作業なしでそのまま動く

## iPhoneで公開する手順（GitHub Pages）

1. GitHub に `life-world` という名前の **Public** リポジトリを作る
2. このファイル一式をリポジトリに入れる
3. リポジトリの Settings → Pages → Branch を `main`、フォルダを `/ (root)` にして Save
4. 数分後に `https://<ユーザー名>.github.io/life-world/` で遊べる
5. Safari の共有ボタン →「ホーム画面に追加」で、全画面のアプリのように起動できる
