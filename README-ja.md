[English](README.md)

# Text Replace Extension

Chrome 系ブラウザ向けの、表示中ページのテキストを置換する拡張機能です。

開発用の[表示A/B試作](prototypes/display-ab/README.md)では、人工の原文データを保つ重ね表示と別閲覧欄を比較できます。拡張機能には組み込んでおらず、Issue #19の既存の本文書換え挙動を修正したものではありません。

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

保存先から受け取る値の型は `unknown` です。オブジェクトや配列であることを確かめてから、各項目が文字列や真偽値などの条件に合うかを調べます。既定値は従来どおりです。ルールの正規化で `null` になった項目は除きます。任意の処理を実行するゲッターや `Proxy` は対象外です。

`loadSettings` はChrome storageから読んだ値を正規化し、`saveSettings` は正規化後の設定1件を保存して同じ値を返します。Chrome APIの失敗は従前どおり呼出元へ伝播します。型検査は生成tool・共有処理と設定回帰テストを含み、生成一致は3件を確認します。Chrome実機・Store公開は別の受入です。

## 共有置換と選択位置の型契約

[Issue #6](https://github.com/Special-Rapid/replace-text-extension/issues/6) は `text-replacer.ts` を編集元とし、classic `text-replacer.js` と `TextReplaceEngine` のAPIを維持する移行です。ルールの省略値、null要素、URL適用範囲、literal置換、ASCIIのみの大小文字変換、DOM対象とcontenteditableのfalse境界、選択offset mapの既存挙動を保ちます。

ルールの文字列、真偽値、URLパターンは省略できます。置換処理はイベントの対象とその親要素を確認し、テキストの判定に必要なプロパティだけを読みます。保存済みの値を正規化するのは設定処理です。型だけでは、実行時に不正なルールを検出できるとは限りません。`applyRulesToText` は文字列を置換し、`null` と `undefined` はそのまま返します。

型、生成結果、既存機能の確認には `npm run check` を使います。[Issue #34](https://github.com/Special-Rapid/replace-text-extension/issues/34) の[ブラウザー試験](tests/README.md)では、`npx --no-install playwright install chromium` でChromiumを導入してから、`npm run qa:browser` を実行します。一時プロファイルで拡張機能を読み込み、設定画面とテスト用ページで、URLだけが変わる遷移、動的なテキスト、入力欄の選択範囲を確認します。この試験では、実際のIMEや普段使うChromeのプロファイル、外部サイトでの動作は未確認です。ブラウザーの再起動と拡張機能の無効化も対象外です。マニフェストと権限は変更していません。

設定画面の型検査では `tsconfig.options.json` と共有モジュール2件の型宣言を使います。`build-options.mts` が更新するのはルートの `options.js` だけです。実行時に `options.html` の必須要素とテンプレート内の入力欄やボタンの種類を確認します。保存時はルールIDを省き、保存後の正規化で補います。

ページ内で動くスクリプトは `tsconfig.content.json` と共有モジュール3件を使います。`build-content.mts` が更新するのは `src/content-script.js` だけです。保存先から届く変更通知の値は `unknown` として扱います。履歴APIには型を付けた可変長引数を渡し、呼び出し時の `this`、引数、戻り値、例外を保ちます。

ページと拡張機能の実行環境は別々です。拡張機能はページの移動時と入力処理の前にURLを確認し、ページの表示中はタイマーでも確認します。ルールの対象外に移ったときは、編集していない部分を原文に戻します。全文を入力し直したのか、表示中の文を編集したのか区別できない場合は、入力値を残します。

## 設定読込に失敗した場合の保存保護

初期設定の読込・正規化・画面表示が成功するまで、ルール追加と保存を無効にします。操作handlerでも同じ条件を確認し、読込失敗を空設定の保存へ変えません。読み込み中は状態を表示し、失敗時には画面の再読み込みを案内します。手動で画面を再読み込みし、その画面で読込が成功した場合だけ編集と保存へ戻ります。正当に空の設定を読み込んだ場合の空保存は維持します。

保存先は `chrome.storage.local.settings` の単一値です。今回の保護範囲はこの画面の初期化と保存handlerで、他tabとの競合制御を追加したものではありません。保存完了後だけ成功を表示する既存順序と、IDを省略する既存保存形式を保ちます。実Chrome拡張の動作確認は別途残ります。

## 保存中の操作と表示設定

[Issue #16](https://github.com/Special-Rapid/replace-text-extension/issues/16) では、同じ設定画面で保存中の二重書込みと編集内容の消失も防ぎます。保存開始後は「保存しています…」を完了まで表示し、保存・追加・入力・有効/URL対象切替・並替・削除を一時停止します。操作handlerも同じ状態を確認します。成功はstorageの完了後だけ表示し、失敗時は保存前の入力を残して再試行できる状態へ戻します。成功後の文字列の整形・ID省略形式は従来どおりです。URL欄や並替ボタンの本来の無効条件は保存後も維持します。

これはこの画面内の同時操作を抑止する仕組みです。他tabの更新との競合制御、storage処理の取消、タイムアウト、exactly-onceを保証しません。処理が返らない間は保存中のままとし、完了したと推測して編集を再開しません。

画面の対応範囲はlight固定・日本語です。テーマ/言語切替を提供していないため、切替・選択保存・System追従・複数localeのvariantはN/Aです。今回それらの追加や全体style整理は行いません。OSの `prefers-reduced-motion: reduce` ではボタンhoverと状態表示の移動・transitionを抑えます。

`node --test tests/options.test.mts` は実際の生成JSと最小DOM/storage fixtureで、読込失敗・保留、表示例外、再読込、正当な空保存、遅い保存中の連打と全編集拒否、成功/拒否/失敗後の解除と再試行を検査します。最小DOMは実ブラウザーや支援技術の証明ではありません。実Chrome拡張・Store公開は引き続き別の受入です。

## 設定画面のUI

設定画面は日本語とライトテーマに対応しています。保存を最も目立つ操作とし、追加・並べ替えは控えめに、削除は枠線で区別します。`options.css` の共通スタイルで、読み上げ用の2つの通知領域を1か所にまとめています。URLの適用範囲を切り替えても入力欄と入力値を維持します。並べ替えると移動したルール名に、削除すると隣のルール名にフォーカスが移ります。最後のルールを削除すると追加ボタンに移ります。[Issue #26](https://github.com/Special-Rapid/replace-text-extension/issues/26) で扱う変更です。保存方法・権限・置換処理・復旧動作は従来どおりです。

## ライセンス

このプロジェクトのコードは[MIT License](LICENSE)で提供します。第三者の依存パッケージには、それぞれのライセンスが適用されます。
