# 3DGS World Viewer

広域 3D Gaussian Splatting シーンをブラウザ上でフライカメラで自由に探索できるWebビューアです。

- **レンダラー**: [Spark 2.x](https://sparkjs.dev/) + Three.js(WebGL2、LoD対応で1億スプラット級の広域シーンも表示可能)
- **ホスティング**: Contabo VPS + [Coolify](https://coolify.io/)(Dockerfile でビルド、GitHub `main` へのpushで自動デプロイ)。前面は Cloudflare プロキシ
- **シーン保存**: Cloudflare R2(presigned URLでブラウザからR2へ直接ダウンロード)

## 機能

- WASD + マウスのフライカメラ(Shift加速 / Ctrl減速 / E・Qで上昇下降 / タッチ・ゲームパッド対応)
- ダブルクリックした地点への飛行、視点リセット(R)
- シーン一覧パネル(R2バケットから自動検出 + `scenes.json` マニフェストでメタデータ付与)
- 設定パネル(移動速度・視点感度・FOV・解像度スケール・スプラット品質・LoD詳細度・軽量モード)
- **軽量モード(スマホ向け)**: スマホ・タブレットでは自動でオン。視線の中心は細かいまま、画面の端・背後の LoD 詳細と LoD の描画スプラット数(0.7倍)、描画解像度の上限(devicePixelRatio 2→1.5)を下げます。AR ページにも適用。LoD を使わないシーンでは解像度の上限だけが効きます
- FPS / スプラット数 / カメラ座標のHUD、進捗バー付きローディング
- スクリーンショット保存(P)、フルスクリーン(F)、URLハッシュでのシーン共有
- **スマホAR(マーカー固定)**: 印刷したマーカーにシーンを固定してカメラ越しに表示([AR.js](https://github.com/AR-js-org/AR.js) + Spark)

## アーキテクチャ

```
ブラウザ ──(静的ファイル + /api)── Express on Coolify (VPS)
   │                                   │
   │  GET /api/scenes                  │ ListObjectsV2 + scenes.json
   │  GET /api/scenes/url?key=...      │ presigned URL発行 (数ms、R2への通信なし)
   │                                   ▼
   └──(スプラット本体を直接ダウンロード)──▶ Cloudflare R2
```

大きなシーンファイルはアプリサーバを経由せずR2から直接取得するため、サーバのタイムアウトやメモリの制約を受けません。

## セットアップ

### 1. R2 バケットの作成

1. [Cloudflareダッシュボード](https://dash.cloudflare.com/) → **R2 Object Storage** → **バケットを作成**(例: `3dgs-scenes`)
2. **R2 → API → R2 APIトークンを管理** → **APIトークンを作成**
   - 権限: **オブジェクト読み取り専用**(このアプリはダウンロードURLの発行のみ行うため)
   - 必要なら対象バケットを限定
   - 作成後に表示される **アクセスキーID** と **シークレットアクセスキー** を控える(シークレットは一度しか表示されません)
3. アカウントIDは R2 概要ページ右側の「アカウントID」からコピー

### 2. R2 バケットの CORS 設定

ブラウザがpresigned URLでR2から直接ファイルを取得するため、CORS設定が**必須**です。

バケット → **設定** → **CORSポリシー** → **CORSポリシーを追加** に以下を貼り付け(オリジンは公開サイトのURLに変更):

```json
[
  {
    "AllowedOrigins": [
      "https://3dgs.kazu107.xyz",
      "http://localhost:3000",
      "http://localhost:5173"
    ],
    "AllowedMethods": ["GET", "HEAD"],
    "AllowedHeaders": ["range", "if-match", "if-none-match"],
    "ExposeHeaders": ["Content-Range", "Content-Length", "ETag", "Accept-Ranges"],
    "MaxAgeSeconds": 3600
  }
]
```

`AllowedOrigins` は `スキーム://ホスト` の完全一致です(パスを含めない・末尾スラッシュなし)。反映まで30秒ほどかかります。

### 3. 本番の環境変数(Coolify)

Coolify(SSHトンネル経由の管理画面)→ プロジェクト **3dgs-viewer** → アプリ **3dgs-viewer** → **Environment Variables** に設定します。秘密情報をイメージに含めないよう、**Runtime のみ**(Build 時には渡さない)で登録してください。変更後は再デプロイで反映されます。

| 変数 | 必須 | 説明 |
| --- | --- | --- |
| `R2_ACCOUNT_ID` | ✅ | CloudflareアカウントID |
| `R2_ACCESS_KEY_ID` | ✅ | R2 APIトークンのアクセスキーID |
| `R2_SECRET_ACCESS_KEY` | ✅ | R2 APIトークンのシークレット |
| `R2_BUCKET` | ✅ | バケット名 |
| `R2_PREFIX` | - | このプレフィックス配下のみ公開(例: `scenes/`) |
| `R2_URL_EXPIRES` | - | presigned URLの有効期限秒(デフォルト3600) |
| `R2_PUBLIC_BASE_URL` | - | カスタムドメイン配信時のベースURL(**必ず `https://` から記述**。例: `https://assets.example.com`)。下記参照 |

環境変数が未設定の場合、サイトはSpark公式のデモシーンを表示します(動作確認用)。

### 4. シーンのアップロード

対応形式: `.spz` `.ply` `.splat` `.ksplat` `.sog` `.rad`(`.spz` が容量と読み込み速度のバランスで推奨)

#### 方法A: アップロードスタジオ(推奨)

**`upload-studio.bat` をダブルクリック**するだけで起動します。ブラウザが開いたら:

1. 「ファイルを選択」またはウィンドウにファイルをドラッグ&ドロップ → その場でプレビュー(3DGSも点群PLYもOK)
2. 複数ファイルを追加した場合の扱いを選べます:
   - **合成(同時表示)**: 複数のスキャンを1つのワールドに合成。各レイヤーの位置(X/Y/Z)・向き・倍率を数値入力でその場で調整でき、プレビューに即反映されます。公開後は画面下部のバーでレイヤーの表示/非表示を切替
   - **切替(3DGS⇔点群)**: 同じシーンの別表現として登録し、カメラ位置を保ったまま切り替え
3. フライカメラで移動して見せたい構図を決め、「**+ 現在の視点を追加**」をクリック。複数登録でき、名前も付けられます(最初の視点が開始位置。未登録ならアップロード時の視点)
   - **COLMAPのカメラ位置から選ぶことも可能**: 「**images.txt を読み込む**」(またはimages.txtをドラッグ&ドロップ)→ ◀ ▶ で撮影カメラの位置を巡回 → 「視点に追加」。RealityScanの ALIGNMENT → Export → Registration → Colmap(ASCII)で出力したimages.txtに対応。シーンのX軸180°回転は自動で合わせます
4. 「**全体の配置**」でシーン全体の位置・回転(XYZ)・倍率を調整できます(傾いたスキャンの水平出しや、大きさ・向きの補正)。調整した状態がそのまま保存・表示されます
5. 設定パネルで初期移動速度を調整(現在の速度がそのまま保存されます)
6. シーン名・説明を入力して「**R2 にアップロード**」

**3DGS の `.ply` は自動で `.spz` に圧縮してからアップロードします**(「PLY を SPZ に圧縮してアップロード」、既定オン)。
- 容量が数分の1になり、公開サイトでの読み込みが速くなります。変換はブラウザ内(ワーカー)で行い、R2 には `.spz` だけが保存されます
- 点群の `.ply`(ガウシアンの属性がないもの)は判定して変換せずにそのまま送ります。ファイル一覧の「→ SPZ に変換」「点群(変換なし)」で確認できます
- 「色の視点依存(球面調和)」を減らすとさらに小さくなります(見る角度による色の変化が弱くなる)。プレビューには反映されず、アップロード時にだけ適用されます
- 見えないほど透明なスプラット(不透明度 1/255 未満)は変換時に取り除きます
- SPZ は座標を固定小数点で保存するため、原点から ±2,048 を超える広域シーンでは自動的に座標の精度を下げて溢れを防ぎます(±4,000 程度で約1mm、±3万程度で約4mm。±13万を超えるシーンは変換しません)
- 変換できなかった場合(ASCII の PLY など)は、通知を出して元の `.ply` のままアップロードします

ファイル本体のアップロードと `scenes.json` への登録(視点・移動速度・表示データ・LoD設定込み)まで自動で行われ、公開サイトのシーン一覧に即反映されます。

必要な準備(初回のみ):
- `.env.example` をコピーして `.env` を作成し、R2の接続情報を記入
- APIトークンは「**オブジェクト読み取りと書き込み**」権限で作成(本番サーバ側は読み取り専用でも動作します)

> アップロード機能はローカル起動時のみ有効です(`--upload` フラグ)。本番の公開サイトには書き込みAPIは存在しません。

#### 方法B: 手動アップロード

- **ダッシュボード**: バケットページにドラッグ&ドロップ(300MBまで)
- **rclone / wrangler**(大容量向け):

```bash
# wrangler の例
npx wrangler r2 object put 3dgs-scenes/scenes/my-city.spz --file=./my-city.spz --remote
```

アップロードしたファイルは自動的にシーン一覧へ表示されます(30秒キャッシュ)。

### 5. scenes.json マニフェスト(任意)

バケットの `R2_PREFIX` 直下に `scenes.json` を置くと、表示名・説明・初期カメラなどを指定できます:

```json
{
  "scenes": [
    {
      "id": "city",
      "name": "都市スキャン",
      "description": "ドローン撮影から生成した広域シーン",
      "key": "scenes/city.spz",
      "options": { "lod": true, "extSplats": true },
      "transform": { "rotationDeg": [180, 0, 0], "position": [0, 0, 0], "scale": 1 },
      "camera": { "position": [10, 20, 30], "target": [0, 0, 0], "fov": 65 },
      "moveSpeed": 8,
      "variants": [
        { "name": "3DGS", "key": "scenes/city.spz" },
        { "name": "点群", "key": "scenes/city-points.ply" }
      ],
      "viewpoints": [
        { "name": "全景", "position": [10, 20, 30], "target": [0, 0, 0], "fov": 65 },
        { "name": "駅前", "position": [3, 2, 5], "target": [0, 1, 0] }
      ]
    }
  ]
}
```

| フィールド | 説明 |
| --- | --- |
| `key` | バケット内のオブジェクトキー(必須) |
| `options.lod` | ランタイムLoDツリー構築。未指定時は`true`(`.rad`は事前構築済みのため常に無効)。アップロードスタジオの「LoD 構築」は**既定オフ**で、オフのまま保存すると`false`が記録される |
| `options.extSplats` | 32byte/スプラットの高精度座標。原点から離れる広域シーンで推奨 |
| `options.paged` | ページングストリーミング(チャンク分割`.rad`用) |
| `options.maxSplats` | 読み込むスプラット数の上限 |
| `transform.rotationDeg` | 回転(度)。3DGSデータは通常Y軸下向きのためデフォルト `[180,0,0]` |
| `camera` | 初期カメラ位置・注視点・FOV(省略時はバウンディングボックスから自動配置) |
| `moveSpeed` | 初期移動速度(省略時はシーン規模から自動計算) |
| `variants` | 同じシーンの複数の表示データ(3DGS版・点群版など)。画面下部のスイッチでカメラ位置を保ったまま切替 |
| `layers` | **合成ワールド**: 複数ファイルを同時表示して1つのワールドに合成。各レイヤーに `key` と `transform`(`position` / `headingDeg` / `scale` / `rotationDeg`)を指定。画面下部のバーでレイヤーごとの表示/非表示を切替 |
| `world` | **シーン全体の配置**。`position` / `rotationDeg`(XYZ度)/ `scale` をシーン全体(全レイヤー)に適用。アップロードスタジオの「全体の配置」で調整した値が保存される |
| `viewpoints` | 名前付き視点のリスト。画面下部のバー、または数字キー1〜9で移動。最初の視点が開始位置 |

マニフェストに載せていないファイルも自動検出されて一覧に表示されます。

## スマホAR(マーカー固定)

印刷したマーカーの上にシーンを固定して、スマホのカメラ越しに表示します。WebXRを使わず[AR.js](https://github.com/AR-js-org/AR.js)(カメラ映像+画像認識)で動くため、**iOS Safari・Android Chrome 両対応**(アプリ不要)。

### 使い方

1. 通常ビューアでシーンを開き、上部の **ARアイコン**(六角形)をタップ → ARビューア(`/ar.html`)が開きます。QRコードに `https://<アプリ>/ar.html#scene=<シーンID>` を入れておけば、読み取るだけでそのシーンのARが起動します
2. マーカーの種類を選び、「**マーカーを表示 / 印刷**」で表示 → 印刷(または別画面に表示)して平らな面に置く
   - **Hiro マーカー**(標準・おすすめ): 追従が安定。公式画像リンクから印刷すると確実です
   - **バーコード(QR風マトリクス)マーカー**: [印刷用マーカー集](https://github.com/nicolocarpignoli/artoolkit-barcode-markers-collection)から番号を選んで印刷
3. 「**ARを開始**」→ カメラを許可 → マーカーにカメラを向けるとシーンが出現します
4. 実行中は「大きさ」「高さ」スライダーでシーンの見え方を調整できます

> **QRコードそのものは追従できません**。QRは模様が単純すぎて画像トラッカーが特徴点を拾えないため、上記の専用マーカーを使います。QRは「ARページのURLを開く」launcherとして併用するのが定番です。

### 制約(重要)

- **HTTPS必須**。カメラは `https://` でのみ使えます(本番は Cloudflare 経由で常にHTTPS)。ローカルは `localhost` のみ可
- AR.jsは**SLAMではない**ため、シーンはマーカーがカメラに映っている間だけ固定されます。マーカーが画面外に出ると追従が切れます → 「机の上のマーカーに置いて眺める」用途向き。広く歩き回る用途には不向きです
- 小さいマーカーに大きいシーンを固定すると位置がブレやすくなります(なるべく大きく印刷)
- モバイルGPU負荷を抑えるため、AR表示は軽量なシーン(〜数十万スプラット)推奨

## 広域シーンのベストプラクティス

- **〜3,000万スプラット**: そのままアップロードでOK。ビューアが読み込み時にLoDツリーを構築します(100万スプラットあたり1〜3秒)
- **それ以上 / 読み込み時間を短縮したい**: [Sparkのbuild-lod CLI](https://sparkjs.dev/docs/lod-getting-started/)で事前に `.rad` へ変換
  - `--rad-chunked` で分割した場合はHTTP Rangeでのオンデマンド読み込みになるため、presigned URLでは動きません。**カスタムドメインを接続した公開バケット**にして `R2_PUBLIC_BASE_URL` を設定してください(CloudflareのCDNキャッシュも効きます)
- 原点から数百m以上広がるシーンは `options.extSplats: true` を推奨(座標の量子化誤差を防止)

## ローカル開発

```bash
npm install
cp .env.example .env   # R2の値を記入(なくてもデモシーンで動作)
npm run build          # フロントエンドをビルド
npm start              # http://localhost:3000
```

開発時のホットリロード: `npm start` でAPIサーバを起動したまま、別ターミナルで `npm run dev`(Vite devサーバが `/api` を3000へプロキシ)。

> **注意 (Windows + OneDrive)**: OneDrive同期フォルダ内では Node の再帰的ファイル削除がクラッシュすることがあるため、`dist/` のクリーンはOSネイティブコマンドで行っています(`scripts/clean-dist.js`)。`node_modules` をOneDrive同期から除外するとインストールも高速になります。

## デプロイ

本番は Contabo VPS 上の Coolify(プロジェクト **3dgs-viewer**)で動いています。

- GitHub の `main` へpushすると、VPS の systemd タイマー `3dgs-viewer-autodeploy`(2分おき)が新しいコミットを検知し、Coolify が `Dockerfile` でビルドしてローリング更新します(イメージ内の `HEALTHCHECK` が通るまで旧コンテナは残ります)
- 手動で再デプロイしたいときは、Coolify の管理画面からアプリの **Redeploy** を押します
- TLS は Cloudflare オリジン証明書(`3dgs.kazu107.xyz` 専用、2027年11月20日まで)を Traefik に設定しています。Cloudflare の SSL モードは「フル」
- 旧 Heroku アプリ `viewer-3dgs` は dyno 0・自動デプロイ無効で停止中(`Procfile` は Heroku に戻す場合のために残しています)

## 操作方法

| 入力 | 動作 |
| --- | --- |
| W / A / S / D、矢印キー | 前後左右に移動 |
| E / Q | 上昇 / 下降 |
| Shift / Ctrl | 加速(5倍)/ 減速(0.2倍) |
| 左ドラッグ / 右ドラッグ | 視点回転 / パン |
| ホイール | 前進 / 後退 |
| ダブルクリック | クリック地点へ飛行 |
| R / F / P / H | 視点リセット / フルスクリーン / スクリーンショット / ヘルプ |
| タッチ | 1本指: 回転、2本指: パン、長押し: 前進 |

## トラブルシューティング

| 症状 | 原因と対処 |
| --- | --- |
| シーン読み込みで CORS エラー | R2バケットのCORSポリシー未設定 / `AllowedOrigins` がアプリのURLと不一致(上記手順2) |
| 一覧に何も表示されない | `R2_PREFIX` と実際のキーの不一致、または対応拡張子でない |
| 「R2未設定」と表示される | Coolify の環境変数(`R2_ACCOUNT_ID` / `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY` / `R2_BUCKET`)が設定されているか確認 |
| 読み込み途中で失敗する | presigned URLの期限切れ(`R2_URL_EXPIRES` を延長) |
| 広域シーンで遠景がチラつく | `scenes.json` で `options.extSplats: true` を設定 |
