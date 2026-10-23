# 原文保持のA/B比較試作

Issue #19の方式選択用です。Aは人工の元ページへ重ねる読み取り専用レイヤー、Bは同じ内容の別閲覧欄です。自動割当・分析収集・外部送信はありません。既存の拡張機能には組み込まず、manifest・content-script・storage契約は変更していません。本番の原文書換え不具合は未解決です。

## 起動と切替

repo rootで、開発依存が導入済みなら次を実行します。未導入の場合だけ既存手順の `npm ci --ignore-scripts` が必要です。Nodeのglobal切替や新規ブラウザー導入は行いません。

```sh
node node_modules/typescript/bin/tsc -p prototypes/display-ab/tsconfig.json
python3 prototypes/display-ab/serve.py
```

`http://127.0.0.1:8798/prototypes/display-ab/` を開き、表示方式のradioでA/Bを切り替えます。試作専用serverはloopbackの8798だけで待ち受け、許可した4ファイルだけを配信します。終了はserverのターミナルで `Ctrl+C`。portが使用中なら他processを停止せず、占有元を確認してください。

- 共通：置換前/置換後を変更すると全文を置換表示します。長文を切詰めたり、長いため適用しなかったりはしません。閲覧欄は縦にスクロールできます。
- A：「原文を編集する」で元のフォームへ戻り、「置換表示に戻る」で重ね表示へ戻ります。編集/閲覧を明示的に切り替える方式です。
- B：左（狭幅では上）の原文を編集しながら、右（下）の置換表示を閲覧します。
- 「本文を1段落追加する」は人工サイトによるDOM更新の模擬です。「原文保持を検査する」は現在の入力と原文DOMを保持して両方式を表示し、FormData・元要素の保持を検査します。
- 模擬保存は入力/原文DOM更新時、模擬送信はフォームのbuttonから実施します。結果は詳細欄で確認できます。HTTP送信せず、リロードで破棄します。

## 実現方式と制約

表示処理は元の `#original` 以下のnode/valueへ書き込みません。元ノードを移動/置換せず読み取り、既存の純粋置換engineで表示文を作り、元領域の外にある `#preview` へ `textContent` で描画します。HTMLとして実行しません。表示用host・操作欄は人工fixtureの外にあります。Aの `inert` は元領域の外側wrapperへ適用するため、原文 `innerHTML` に混入しません。元document全構造の不変や、任意サイトによる外側wrapperの保存までは保証しません。

両案とも本文・入力値・書式付きメモを同じplain-text閲覧モデルへ写します。元の太字・リンク・button・任意サイトのレイアウト/イベントは再現しません。Aの長文は表示層自身で折返すため、元サイトの文字位置と一致しません。透明なクリック透過や偽の編集欄で位置の不一致を隠さず、Aの閲覧中は元フォームをinertにして、明示操作で編集へ戻します。これは試作するUX案であり、本番への機能制限採用ではありません。

コピー/読上げ対象は閲覧欄では置換文、元の編集領域では原文です。clipboardの上書きは行いません。composition中は閲覧更新を待ち、確定後に更新します。閲覧欄のscrollと原文のscrollは同期せず、それぞれ独立します。更新はrequestAnimationFrameへまとめますが、本文全体を毎回読み直すため巨大ページへの汎用対応は未実証です。試作では固定人工fixtureだけを使用し、実サイトやユーザーデータを読みません。

## 検証

インストール済みego-browserを使用するブラウザー回帰です。server起動後、repo rootで実行します。ブラウザーの既存状態を清掃せず、この試作専用TaskSpaceだけを使います。

```sh
ego-browser nodejs < prototypes/display-ab/browser-regression.mjs
```

21項目で、A/B切替、Textを含む元ノードidentity、原文HTML/text/value/FormData、全文長文置換と縦scroll、compositionイベント模擬、動的本文/editable、自動保存と模擬送信、DOM選択、Aのfocus/inert、Bの同時編集、空検索/空置換を確認します。回帰を繰り返す場合は人工fixtureを再読み込みします。CLI scriptは後続の描画確認にTaskSpaceを残すので、確認完了後は同じTaskSpaceに `finish({ keep: [] })` を呼んで閉じてください。

生成JS一致は次で検査できます。

```sh
node node_modules/typescript/bin/tsc -p prototypes/display-ab/tsconfig.json --outFile /tmp/replace-ab-generated.js
cmp prototypes/display-ab/prototype.js /tmp/replace-ab-generated.js
git diff --check
```

2026-10-23のego-browser人工fixtureでは21項目PASS。初回の保存比較は検査JSONのキー構成の不一致で失敗し、検査側を修正して再実行しました。locale分離後の最終回帰も21項目PASSです。

描画比較ではA/Bそれぞれ390px幅・200%文字で全文が折返し、documentはclient/scrollとも375px、閲覧欄は294pxで横overflowなし。キーボード入力からTabでメモ→書式付きメモへ移動し値を保持。AX treeではA閲覧中のtextboxは置換条件2件、Bは条件2件＋原文3件で、Aの覆われた原文入力は操作/読上げ対象から除外されます。実スクリーンリーダーの発声・実OS IME・OS clipboardは未実証です。DOM選択とcomposition模擬を実機証拠へ読み替えません。

人工原文256文字を置換後32,114文字にした同条件で、各方式20回の同期読取り/置換/DOM構築の計測はA中央値0.1ms・最大0.2ms、B中央値0.1ms・最大0.9msでした。paint/layout・入力遅延・メモリー・実サイト性能の値ではなく、方式の優劣を証明しません。長いrAF待機を含む最初の計測はツールの15秒timeoutで未完となり、タブreloadで破棄してから同期計測へ限定しました。

## UIの範囲

U2。元のoptions UIを変更せず、人工サイトと比較操作用の新規surfaceです。比較、原文保護、focus/inert、全文到達、拡大/狭幅、状態保持が主要受入です（PUR/FRM/ACC/RSP/TRU/REV）。色・文字・間隔は試作専用semantic tokenを使います。既存options CSSは独立した製品画面のため流用せず、native radio/button/fieldset/detailsを優先します。localeは日本語だけで、動的文言はlocale.ts、静的文言はindex.htmlを正本とします。テーマ/言語切替は未提供でN/A。技術的な計測や保存payloadは開発用の比較判断に必要なためdetailsへまとめています。画面内の模擬保存結果は検査対象そのものなので、短時間Toastで消さず詳細欄に残します。
