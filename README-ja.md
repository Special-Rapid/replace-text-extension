[English](README.md)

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

入力は `unknown` とし、既存のobject・array・文字列・boolean確認を維持します。型assertionは、その確認後のプロパティ読取り、確認済みarrayとprimitive、`filter(Boolean)` がrule/nullからnullを除く箇所に限定しています。新しいruntime検証を追加したものではなく、任意のgetterやProxyが安全な保存データであることを保証するものでもありません。

`loadSettings` はChrome storageから読んだ値を正規化し、`saveSettings` は正規化後の設定1件を保存して同じ値を返します。Chrome APIの失敗は従前どおり呼出元へ伝播します。型検査は生成tool・共有処理と設定回帰テストを含み、生成一致は3件を確認します。Chrome実機・Store公開は別の受入です。

## 共有置換と選択位置の型契約

[Issue #6](https://github.com/Special-Rapid/replace-text-extension/issues/6) は `text-replacer.ts` を編集元とし、classic `text-replacer.js` と `TextReplaceEngine` のAPIを維持する移行です。ルールの省略値、null要素、URL適用範囲、literal置換、ASCIIのみの大小文字変換、DOM対象とcontenteditableのfalse境界、選択offset mapの既存挙動を保ちます。

ルール型は既存の省略可能な文字列・boolean・URL配列の契約を表し、保存入力の正規化は引き続きsettingsが担当します。DOM型は実Node/HTMLElementとEventTargetの既存guardに対応し、assertionは非標準targetのプロパティ読取りとinstanceof確認後の親elementに限ります。型は任意のgetter・Proxyや不正なルールのruntime安全性を保証しません。`applyRulesToText` は文字列を変換し、null/undefinedをそのまま返す呼出し契約です。

置換・URL・選択位置・入力type・editable境界の回帰テストをstrict検査して実行します。画面やmanifestを変更せず、Chrome拡張の実機受入は別途残します。

optionsの型検査は `tsconfig.options.json`、固定生成は `build-options.mts` で行います。共有2件の型宣言を参照しますが、更新先はrootの `options.js` だけです。DOMの型接続は同梱 `options.html` の固定ID・template内selectorに対応し、任意DOMのruntime検証を追加していません。既存保存payloadはルールIDを省略し、保存後の正規化で補います。

content-scriptの型検査は `tsconfig.content.json`、固定生成は `build-content.mts` で行い、共有3件の型を参照して `src/content-script.js` だけを更新します。Node状態・フォーム状態・選択位置・タイマーを型で表し、既存DOM guardを維持します。history wrapperは既存の `arguments` をそのまま渡し、型接続だけを加えています。storage変更通知の値は `unknown` のまま正規化します。実Chromeの注入・IME・選択位置・SPAの受入は未確認です。

## 設定読込に失敗した場合の保存保護

初期設定の読込・正規化・画面表示が成功するまで、ルール追加と保存を無効にします。操作handlerでも同じ条件を確認し、読込失敗を空設定の保存へ変えません。読み込み中は状態を表示し、失敗時には画面の再読み込みを案内します。手動で画面を再読み込みし、その画面で読込が成功した場合だけ編集と保存へ戻ります。正当に空の設定を読み込んだ場合の空保存は維持します。

保存先は `chrome.storage.local.settings` の単一値です。今回の保護範囲はこの画面の初期化と保存handlerで、他tabとの競合制御を追加したものではありません。保存完了後だけ成功を表示する既存順序と、IDを省略する既存保存形式を保ちます。実Chrome拡張の動作確認は別途残ります。

## 保存中の操作と表示設定

[Issue #16](https://github.com/Special-Rapid/replace-text-extension/issues/16) では、同じ設定画面で保存中の二重書込みと編集内容の消失も防ぎます。保存開始後は「保存しています…」を完了まで表示し、保存・追加・入力・有効/URL対象切替・並替・削除を一時停止します。操作handlerも同じ状態を確認します。成功はstorageの完了後だけ表示し、失敗時は保存前の入力を残して再試行できる状態へ戻します。成功後の文字列の整形・ID省略形式は従来どおりです。URL欄や並替ボタンの本来の無効条件は保存後も維持します。

これはこの画面内の同時操作を抑止する仕組みです。他tabの更新との競合制御、storage処理の取消、タイムアウト、exactly-onceを保証しません。処理が返らない間は保存中のままとし、完了したと推測して編集を再開しません。

画面の対応範囲はlight固定・日本語です。テーマ/言語切替を提供していないため、切替・選択保存・System追従・複数localeのvariantはN/Aです。今回それらの追加や全体style整理は行いません。OSの `prefers-reduced-motion: reduce` ではボタンhoverと状態表示の移動・transitionを抑えます。

`node --test tests/options.test.mts` は実際の生成JSと最小DOM/storage fixtureで、読込失敗・保留、表示例外、再読込、正当な空保存、遅い保存中の連打と全編集拒否、成功/拒否/失敗後の解除と再試行を検査します。最小DOMは実ブラウザーや支援技術の証明ではありません。実Chrome拡張・Store公開は引き続き別の受入です。

## 設定画面のUI

[Issue #26](https://github.com/Special-Rapid/replace-text-extension/issues/26) は、配布する設定画面を未mergeのA/B試作と分けて監査します。既存の暖色と日本語・light固定の対応範囲を保ちます。保存を主操作、追加・並替を補助操作として示し、削除は危険操作の色の枠で区別します。余白・見出し・パネル・コントロール・focusの共通tokenは `options.css` に置きます。状態表示は2つのlive regionを保った1つの領域にまとめ、空のメッセージ2段分の余白を避けます。URL対象の切替では入力DOMと現在値を保ち、並替後は移動したルールのラベル、削除後は隣のルール、最後のルールを削除した場合は追加ボタンへfocusを移します。保存・権限・入力値の置換・復旧の意味は変えません。外観変更は確認用の提案であり、新しい置換方式の採用やStore公開を意味しません。
