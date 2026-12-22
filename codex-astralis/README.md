# Codex Astralis — 宵空の写本ビューア

ビルドツールを使わず、HTML・CSS・Vanilla JavaScript で動作する静的な学習／創作UIです。Wikipedia REST API の現代の天体情報と、歴史資料を参照したローカルの史料メモを分けて表示します。

## 公開・起動方法

- 公開ページ（GitHub Pages）: <https://gggggura-dot.github.io/codex-astralis/>
- ローカル確認: `codex-astralis/` をローカルHTTPサーバーで配信して開くと、全1,106天体・領域マスタ95区分・個別史料60件が読み込まれます（`index.html` を `file://` で直接開いた場合は主要4天体のフォールバック表示で動作します）。
- データベース再生成・検証（Node.js）:
  - `node codex-astralis/scripts/build_db.mjs`（HYGカタログ取得・Wikidata日本語補完・領域マスタ自動マッピング）
  - `node codex-astralis/scripts/validate_db.mjs`（3つのJSONの構文・参照整合性・スキーマ検証）
- GitHub Pages: リポジトリの Pages を有効にし、公開元をリポジトリのルートに設定してください。

## データベース構成

- `data/stars_base.json`: 太陽系7天体＋HYG抽出恒星1,099件（計1,106件、J2000座標・等級・スペクトル型・自動付与された `traditionKeys`）
- `data/traditions_master.json`: 黄道十二宮（12）・トレミーの48星座（48）・中国二十八宿（28）・七曜（7）の計95区分マスタ
- `data/stars_lore.json`: 太陽系・1等星・ベヘニアン恒星・主要2等星を含む60天体の個別史料・欄外注釈・四段階作法

## 出典・ライセンス

- HYG Database (v4.1, Astronexus): <https://github.com/astronexus/HYG-Database>（CC BY-SA 4.0） — `data/stars_base.json` の恒星カタログ基盤として使用しています。
- Wikidata Query Service (SPARQL): <https://www.wikidata.org/>（CC0 1.0） — 恒星の日本語ラベルおよび日本語版 Wikipedia 記事名の補完に使用しています。
- Wikipedia REST API: <https://www.mediawiki.org/wiki/API:REST_API>
- Wikipedia の記事本文は CC BY-SA 4.0 の条件で利用されています。表示される記事へのリンクを出典として確認してください。サムネイルの権利条件は個別に異なるため、各画像の掲載元で確認してください。
- 史料メモは各文献への参照案内で、引用・逐語訳ではありません。史料に基づく記述と後世の編纂・解釈を区別して記しています。

## 免責

本アプリは天文学史・古典占星術・暦書の記録体系を参照した学習／創作UIです。現実の効能、医療効果、予言の的中、その他の結果を保証するものではありません。
