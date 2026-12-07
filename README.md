# LIFE WORLD

自由に人生を生きる、2D見下ろし型のオンラインサンドボックス。

## 現在のバージョン：試作 v0.2（第1期 ③「マルチプレイの基礎」）

- サーバーに接続すると、同じワールドにいる他のプレイヤーが見える（近くの人だけ）
- スポーン地点・外見・ワールドのシードはサーバーが決める
- 位置はサーバーが判定する（速度の上限・ワールドの外に出られない）。手元では入力をすぐ反映し、ずれたら補正する
- 接続が切れたら自動で再接続する。1サーバー最大100人で、101人目は「満員」になる
- サーバーがない場所（GitHub Pages など）で開くと、オフライン（1人用）で遊べる

v0.1 からの機能：ランダムなスポーンと外見、タッチスティック・キーボード移動、4方向の歩きアニメーション、チャンク単位の地面の読み込み。

## ファイル構成

```
life-world/
├─ index.html                       画面の土台
├─ package.json                     サーバーの設定（使うライブラリ: ws）
├─ server/                          ゲームサーバー（Node.js）
│  ├─ index.js                      起動・通信・画面ファイルの配信
│  └─ World.js                      ワールドの状態（参加・退出・移動の判定・近くの人の抽出）
├─ src/
│  ├─ shared/                       クライアントとサーバーで共通
│  │  ├─ constants.js               マスの大きさ・ワールドの広さ・歩く速さ
│  │  ├─ protocol.js                通信の取り決め・人数上限・送信間隔
│  │  ├─ movement.js                移動の計算
│  │  ├─ spawn.js                   スポーン地点の決定
│  │  ├─ appearance.js              外見のランダム生成
│  │  └─ random.js                  シード付き乱数・地形用ノイズ
│  └─ client/                       ブラウザ側
│     ├─ main.js                    起動処理
│     ├─ config.js                  接続先の設定
│     ├─ net/NetClient.js           通信（接続・再接続・入力の送信）
│     ├─ scenes/WorldScene.js       ワールド画面
│     ├─ player/RemotePlayers.js    他のプレイヤーの表示
│     ├─ player/characterTextures.js キャラのピクセルアート生成
│     ├─ world/ChunkRenderer.js     チャンクの読み込みと破棄
│     ├─ world/groundPainter.js     地面のピクセルアート描画
│     └─ input/InputController.js   タッチスティックとキーボード
└─ tests/                           テスト（npm test）
```

## サーバーを公開する手順（Render・無料プラン）

1. https://render.com で「GitHub でサインアップ」する
2. **New → Web Service** を選び、`ochiman22/life-world` を選ぶ
3. 次のように設定する
   - Language: **Node**
   - Branch: **main**
   - Build Command: `npm install`
   - Start Command: `npm start`
   - Instance Type: **Free**
4. **Deploy** を押す。数分後に表示される `https://〜.onrender.com` を開くと、オンラインで遊べる

無料プランは15分間だれも接続していないと停止し、次に開いたときの起動に時間がかかる（画面には「サーバーに接続中…」と出る）。

## GitHub Pages 版

本番のサーバー: https://life-world-uhjt.onrender.com

`https://ochiman22.github.io/life-world/` からも、同じサーバーに接続する（接続先は `src/client/config.js` の `PUBLIC_SERVER_URL`）。
