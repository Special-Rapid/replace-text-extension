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

- `node tests/shared.test.cts`
- `node tests/editable.test.cts`

## 段階的なTypeScript移行

URLパターン判定の編集元は `src/shared/match-pattern.ts` です。Chromeが読む `src/shared/match-pattern.js` は生成物で、manifestと既存のglobal API・読み込み順を維持します。共有設定の編集元は `src/shared/settings.ts` です。共有置換の編集元は `src/shared/text-replacer.ts` です。共有・editable回帰テストの編集元は `tests/shared.test.cts` と `tests/editable.test.cts` で、NodeのCommonJSとして直接実行します。optionsの編集元は `options.ts`、Chromeが読む `options.js` は固定生成物です。content-scriptの編集元は `src/content-script.ts`、Chromeが読む `src/content-script.js` は固定生成物です。製品scriptと既存回帰テストはすべてTypeScriptを編集元にします。型は呼び出し契約を検査するもので、外部入力のruntime検証を追加したものではありません。

Node 22.18以降で開発用の依存をインストールして確認します。

```sh
npm ci --ignore-scripts
npm run build:shared
npm run build:options
npm run build:content
npm run check
```

`build:shared` はstrict型検査を通した `match-pattern.ts`、`settings.ts`、`text-replacer.ts` の3ファイルだけを一時領域へコンパイルし、生成JSを更新します。`check:generated` は同じ生成結果とのbyte一致を検査し、生成物の直接編集を検出します。既存classic scriptの実行モードを維持するため、ブラウザー用コンパイラーの `alwaysStrict` だけは `false` とし、他のstrict検査は有効にしています。生成JSを手で編集せず、TSと生成物を一緒に確認してください。

既存ローカルソースを保全したGit baselineがあり、型移行の変更は別のレビュー対象として管理します。[親Issue #1](https://github.com/Special-Rapid/replace-text-extension/issues/1) に全体の移行範囲、[Issue #2](https://github.com/Special-Rapid/replace-text-extension/issues/2) にこのURLパターン判定の受入条件を記録し、作業branchとPRはIssueのDevelopmentへ関連付けます。ローカルの作業記録とreview manifestは公開対象へ含めません。Chromeへのインストール・ストア公開・権限変更はこの型移行に含みません。


## 共有設定の型と保存契約

[Issue #4](https://github.com/Special-Rapid/replace-text-extension/issues/4) は共有設定処理の移行です。`settings.ts` からChromeが読むclassic `settings.js` を生成し、`TextReplaceShared` のAPI、`settings` key、設定version 1、既存の省略値と保存形式を維持します。新規ルールの `caseSensitive: false` と旧ルールの省略時 `true` は従前どおりです。

入力は `unknown` とし、既存のobject・array・文字列・boolean確認を維持します。型assertionは、その確認後のプロパティ読取り、確認済みarrayとprimitive、`filter(Boolean)` がrule/nullからnullを除く箇所に限定しています。新しいruntime検証を追加したものではなく、任意getterやProxyを安全な保存データと保証するものでもありません。

`loadSettings` はChrome storageから読んだ値を正規化し、`saveSettings` は正規化後の設定1件を保存して同じ値を返します。Chrome APIの失敗は従前どおり呼出元へ伝播します。型検査は生成tool・共有処理と設定回帰テストを含み、生成一致は3件を確認します。Chrome実機・Store公開は別の受入です。

## 共有置換と選択位置の型契約

[Issue #6](https://github.com/Special-Rapid/replace-text-extension/issues/6) は `text-replacer.ts` を編集元とし、classic `text-replacer.js` と `TextReplaceEngine` のAPIを維持する移行です。ルールの省略値、null要素、URL適用範囲、literal置換、ASCIIのみの大小文字変換、DOM対象とcontenteditableのfalse境界、選択offset mapの既存挙動を保ちます。

ルール型は既存の省略可能な文字列・boolean・URL配列の契約を表し、保存入力の正規化は引き続きsettingsが担当します。DOM型は実Node/HTMLElementとEventTargetの既存guardに対応し、assertionは非標準targetのプロパティ読取りとinstanceof確認後の親elementに限ります。型は任意のgetter・Proxyや不正なルールのruntime安全性を保証しません。`applyRulesToText` は文字列を変換し、null/undefinedをそのまま返す呼出し契約です。

置換・URL・選択位置・入力type・editable境界の回帰テストをstrict検査して実行します。画面やmanifestを変更せず、Chrome拡張の実機受入は別途残します。

optionsの型検査は `tsconfig.options.json`、固定生成は `build-options.mts` で行います。共有2件の型宣言を参照しますが、更新先はrootの `options.js` だけです。DOMの型接続は同梱 `options.html` の固定ID・template内selectorに対応し、任意DOMのruntime検証を追加していません。既存保存payloadはルールIDを省略し、保存後の正規化で補います。

content-scriptの型検査は `tsconfig.content.json`、固定生成は `build-content.mts` で行い、共有3件の型を参照して `src/content-script.js` だけを更新します。Node状態・フォーム状態・選択位置・タイマーを型で表し、既存DOM guardを維持します。history wrapperは既存の `arguments` をそのまま渡し、型接続だけを加えています。storage変更通知の値は `unknown` のまま正規化します。実Chromeの注入・IME・選択位置・SPAの受入は未確認です。
