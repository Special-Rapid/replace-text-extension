# Text Replace Extension

Chrome 系ブラウザ向けの、表示中ページのテキストを置換する拡張機能です。

## できること

- options 画面で置換ルールを管理
- ルールごとに `matchAllUrls` を切り替え、全サイト適用か URL パターン適用かを選べる
- `matchAllUrls` を無効にしたルールでは対象 URL パターンを指定できる
- 一致したページで表示テキストを部分一致置換
- ルールごとに `caseSensitive` を切り替えられる
- `input[type=text|search|email|url|tel]` と `textarea` の値も対象
- `contenteditable` ベースの入力欄にも追従
- SPA の URL 変化と動的 DOM 追加を再評価

## 読み込み方法

1. Chrome の `chrome://extensions` を開く
2. 「デベロッパーモード」を有効にする
3. 「パッケージ化されていない拡張機能を読み込む」を選ぶ
4. このディレクトリを指定する

## メモ

- `host_permissions` と `content_scripts` は `"<all_urls>"` を使っています
- 新規ルールの `matchAllUrls` は既定で `true` です
- 既存ルールに `matchAllUrls` がない場合も `true` に正規化されます
- `matchAllUrls` が有効なルールは全サイトで適用され、無効なルールだけが保存された URL パターンで判定されます
- `caseSensitive` の既存挙動と、保存成功メッセージの 3000ms 自動消去はそのままです

## 簡易テスト

- `node tests/shared.test.js`
- `node tests/editable.test.js`
