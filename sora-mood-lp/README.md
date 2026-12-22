# Sora Mood — 空の観測窓

選んだ都市や現在地の Open-Meteo 実データから、**太陽・3層FBMリアル雲・雨・雪・雷・風**を標準ブラウザ（**WebGL2 + Canvas 2D**）のみでリアルタイム演算する全天候観測LPです。

外部ライブラリ・画像素材・有料API・ビルドツールを一切使わず、**HTML / CSS / Vanilla JS の3ファイル分離構成**で構築しており、GitHub Pages でそのまま公開できます。

## 主な機能

- **拡張 Open-Meteo API 連携**: 気温・湿度・雲量（下層/中層/上層）・降水量（雨/にわか雨/雪）・風速・風向・日出/日没（`daily=sunrise,sunset`）を取得
- **背景2層リアルタイム演算エンジン**:
  - `#skyCanvas`（WebGL2 フラグメントシェーダー / 0.6倍解像度スケーリング＋2Dフォールバック）: 日出・日没と現地時刻から太陽の高度・方位角（`uSunDir`）を算出し、昼の青空・朝夕の茜〜黄金・薄明・夜の星と月、および3層FBMノイズ雲（下層・中層・上層）の立体陰影・シルバーライニング・風移流（`uWindVec`）を毎フレーム演算
  - `#precipCanvas`（Canvas 2D パーティクル）: 雨量連動（50〜600本・風斜め・WMO 95–99時の稲妻フラッシュ）、降雪量連動（40〜400個・奥行きぼけ＋`sin`波ゆらぎ＋風横流れ）、晴れ時の微細な大気光粒（ダスト）を描画
- **太陽高度連動のすりガラスUI**: `backdrop-filter: blur(12px)` と昼／夕／夜／荒天に応じた `--ui-surface`・`--ui-text` 自動切替で高コントラストな視認性を確保
- **観測シミュレーター（オーバーライドパネル）**: 画面右下の折りたたみパネルから 5 プリセット（`LIVE（実データ）` / `快晴の昼` / `夕焼けの積雲` / `土砂降り＆雷` / `吹雪の夜`）と 4 スライダー（時刻・雲量・雨量・雪量）で全天候をリアルタイム確認可能
- **インタラクティブ観測マップ（Leaflet + 逆ジオコーディング）**:
  - 画面左下に開閉式のすりガラスパネル（ミニ ⇔ ワイド切替、スマホ幅では下部シート状に表示）を配置し、昼は CARTO Voyager・夕夜は DarkMatter へ自動追従
  - ホバー時は 0ms で緯度・経度と細いクロスヘア（照準）を追従表示し、400ms 静止時のみ BigDataCloud 逆ジオコーディング API で地名（海上は海洋名）を特定（`AbortController` ＋ 小数第2位丸めの `Map` キャッシュで負荷軽減）
  - 任意の地点クリックで発光する観測ピンを設置して空模様へ即座にワープし、都市プリセット選択時にも地図が `flyTo` で双方向同期
- **都市プリセット・座標入力・現在地取得**: 5都市（東京・札幌・那覇・レイキャビク・ロンドン）、緯度・経度バリデーション、Geolocation API（座標非保存）、`AbortController` 競合制御、オフラインフォールバック対応

## ファイル構成

```text
sora-mood-lp/
├── index.html          # 2層背景キャンバス・観測UI・シミュレータードック
├── style.css           # 全画面固定キャンバス・すりガラスUI・太陽高度テーマ変数・レスポンシブ
├── script.js           # Open-Meteo通信・太陽位置算出・WebGL2シェーダー・2D降水エンジン・シミュレーター
├── 企画設計書.md        # 初期企画・要件定義・実装設計書
└── README.md           # 本ファイル
```

## ローカル起動メモ

静的サイトのため、`index.html` を直接開くか、ローカルの簡易Webサーバー経由で閲覧できます（現在地取得機能の確認には `localhost` または HTTPS 環境を推奨）。

```powershell
cd sora-mood-lp
python -m http.server 8000
# ブラウザで http://localhost:8000/ を開く
```

GitHub Pages で公開する場合は、相対パス（`./style.css`, `./script.js`）のまま動作します。

## 出典・クレジット

- [Weather data by Open-Meteo.com](https://open-meteo.com/)（Open-Meteo Weather Forecast API / APIキー不要・非商用利用無料）
- [Leaflet](https://leafletjs.com/) / [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors / [CARTO](https://carto.com/attributions)（地図タイル：CartoDB Voyager / DarkMatter）
- [BigDataCloud Reverse Geocoding API](https://www.bigdatacloud.com/)（無料クライアント逆ジオコーディング・APIキー不要）
