[日本語](README-ja.md)

# Text Replace Extension

A Chrome-compatible browser extension that replaces text on the current page.

The development-only [display A/B prototype](prototypes/display-ab/README.md) compares an overlay and a separate reading pane while preserving the artificial source data. It is not integrated into the extension and does not resolve the shipped content-writing behavior in Issue #19.

## Features

- Manage replacement rules on the options page.
- Use `matchAllUrls` per rule to choose all sites or specific URL patterns.
- Configure target URL patterns when `matchAllUrls` is disabled.
- Replace matching substrings in visible page text.
- Configure `caseSensitive` per rule.
- Include values in `input[type=text|search|email|url|tel]` and `textarea`.
- Follow edits in `contenteditable` fields.
- Reevaluate SPA URL changes and dynamically added DOM content.

## Load the extension

1. Open `chrome://extensions` in Chrome.
2. Enable Developer mode.
3. Select **Load unpacked**.
4. Choose this directory.

## Notes

- `host_permissions` and `content_scripts` use `"<all_urls>"`.
- New rules default to `matchAllUrls: true`.
- Existing rules without `matchAllUrls` also normalize to `true`.
- Rules with `matchAllUrls` apply to every site; only rules with it disabled use their saved URL patterns.
- Existing `caseSensitive` behavior and the 3000ms automatic dismissal of save-success messages are preserved.

## Quick tests

- `node tests/shared.test.cts`
- `node tests/editable.test.cts`

## Incremental TypeScript migration

Edit URL-pattern matching in [`src/shared/match-pattern.ts`](src/shared/match-pattern.ts). Chrome loads its generated `src/shared/match-pattern.js`; the manifest, existing global API, and script order are preserved. Shared settings are authored in [`src/shared/settings.ts`](src/shared/settings.ts), and shared replacement logic in [`src/shared/text-replacer.ts`](src/shared/text-replacer.ts). The shared and editable regression tests are authored in `tests/shared.test.cts` and `tests/editable.test.cts` and run directly as Node CommonJS. The options source is [`options.ts`](options.ts), with fixed generated output `options.js`. The content-script source is [`src/content-script.ts`](src/content-script.ts), with fixed generated output `src/content-script.js`. All product scripts and existing regression tests use TypeScript as their editable source. Types check call contracts; they do not add runtime validation of external input.

Install development dependencies and check with Node 22.18 or later:

```sh
npm ci --ignore-scripts
npm run build:shared
npm run build:options
npm run build:content
npm run check
```

`build:shared` strictly checks and compiles only `match-pattern.ts`, `settings.ts`, and `text-replacer.ts` into a temporary directory before updating their generated JS. `check:generated` compares those outputs byte for byte and detects direct edits to generated files. Only `alwaysStrict` is `false` for browser compilation to preserve classic-script execution; other strict checks remain enabled. Edit TS sources and inspect them together with generated output.

A Git baseline preserves the original local sources; migration changes are reviewed separately. [Parent Issue #1](https://github.com/Special-Rapid/replace-text-extension/issues/1) records the overall migration scope, and [Issue #2](https://github.com/Special-Rapid/replace-text-extension/issues/2) records URL-pattern acceptance criteria. Working branches and PRs are linked through Issue Development. Local work records and review manifests are excluded from publication. Chrome installation, Store publication, and permission changes are outside this migration.

## Shared settings types and storage contract

[Issue #4](https://github.com/Special-Rapid/replace-text-extension/issues/4) covers shared settings migration. `settings.ts` generates the classic `settings.js` consumed by Chrome. The `TextReplaceShared` API, `settings` key, settings version 1, existing defaults, and saved format remain unchanged. New rules retain `caseSensitive: false`, while omitted values in older rules retain the previous `true` default.

Storage values enter as `unknown`. The normalizer checks objects and arrays before reading rule values, accepts string and boolean fields according to the existing defaults, and removes null results explicitly. It handles ordinary stored data. Objects with arbitrary getters and proxies are outside that contract.

`loadSettings` reads and normalizes Chrome storage. `saveSettings` stores one normalized settings value and returns it. Chrome API failures continue to propagate to callers. Type checks include generation tools, shared processing, and settings regression tests; generation checks cover three shared outputs. Real Chrome and Store acceptance remain separate.

## Shared replacement and selection types

[Issue #6](https://github.com/Special-Rapid/replace-text-extension/issues/6) makes `text-replacer.ts` the editable source while retaining classic `text-replacer.js` and the `TextReplaceEngine` API. Existing rule defaults, null entries, URL scope, literal replacement, ASCII-only case folding, DOM targets, `contenteditable=false` boundaries, and selection-offset mapping are preserved.

The rule type allows optional strings, booleans and URL patterns. The replacement engine checks event targets and their parent elements before working with editable text. It only reads the node properties it needs. The settings module normalizes stored values. Static types alone cannot detect every malformed rule at runtime. `applyRulesToText` transforms strings and preserves `null` and `undefined`.

Run `npm run check` for type, generation and regression checks. For [Issue #34](https://github.com/Special-Rapid/replace-text-extension/issues/34), follow the [browser test instructions](tests/README.md). Install Chromium with `npx --no-install playwright install chromium`, then run `npm run qa:browser`. A temporary profile loads the unpacked extension and tests the options page, URL-only transitions, dynamic text and input selections on a synthetic page. This does not cover a physical IME, a personal Chrome profile, restart, disabling the extension or external sites. The manifest and permissions are unchanged.

The options page uses `tsconfig.options.json` and declarations from the two shared modules. `build-options.mts` updates only the root `options.js`. The script checks the required elements and template controls in `options.html` at runtime. Saved payloads omit rule IDs. Normalization restores them after saving.

The content script uses `tsconfig.content.json` and the three shared modules. `build-content.mts` updates only `src/content-script.js`. Storage changes arrive as `unknown`. The history wrappers use typed rest parameters and preserve the receiver, arguments, return value and exceptions. The page and extension have separate JavaScript environments. The extension checks the URL on navigation, before processing edits and during the visible-page timer. When a rule stops matching, it restores untouched text and preserves explicit edits. If it cannot distinguish a new value from an edit to the old display, it keeps the input value.

## Protect saving after a settings-load failure

Rule addition and saving remain disabled until initial loading, normalization, and rendering all succeed. Handlers check the same condition so a failed read cannot become an empty-settings write. Loading displays a status, and failure asks the user to reload the page. Editing and saving resume only after a manual reload succeeds in that new document. Saving legitimately empty settings remains supported.

The authoritative store is the single `chrome.storage.local.settings` value. This protection covers initialization and handlers in this document; it does not add coordination with other tabs. Success remains visible only after storage completes, and the existing ID-free payload format is preserved. Real Chrome extension verification remains separate.

## Saving controls and display support

[Issue #16](https://github.com/Special-Rapid/replace-text-extension/issues/16) also prevents duplicate writes and lost edits while saving within the same settings page. A persistent saving status is shown until completion. Saving, adding, editing, enabled/URL-scope toggles, reordering, and deletion pause during that operation. Handlers enforce the same state. Success is shown only after storage completes; failure retains the pre-save input and restores controls for retry. Existing successful-save string normalization and ID-free payloads remain unchanged. URL fields and reorder buttons retain their normal disabled conditions afterward.

This coordinates operations within this document only. It does not guarantee cross-tab conflict control, storage cancellation, timeouts, or exactly-once writes. An operation that does not settle remains pending; editing is not resumed on an assumed completion.

The UI supports a fixed light theme and Japanese. Theme/language switching is not provided, so switching, preference persistence, System tracking, and multiple-locale variants are N/A. Adding those features or reorganizing all styles is outside this change. OS `prefers-reduced-motion: reduce` suppresses button-hover and status-message movement and transitions.

`node --test tests/options.test.mts` runs the actual generated JS with minimal DOM/storage fixtures. It covers failed/pending reads, render exceptions, reload recovery, legitimate empty saves, repeated activation and all-edit rejection during delayed saves, and control restoration/retry after success, rejection, or failure. Minimal DOM tests do not prove real-browser or assistive-technology behavior. Real Chrome extension and Store acceptance remain separate.

## Settings UI

The settings page uses Japanese labels and a light theme. Save is the primary action. Add and reorder are secondary, and delete has a distinct outline. The shared styles in `options.css` reserve one feedback area for two live regions. Switching URL scope preserves the input and its value. After a move, focus follows the rule label. After deletion, focus moves to a neighboring rule or to Add when the list is empty. [Issue #26](https://github.com/Special-Rapid/replace-text-extension/issues/26) covers these controls. Storage, permissions, replacement behavior and recovery stay unchanged.

## License

This project's code is licensed under the [MIT License](LICENSE). Third-party dependencies retain their respective licenses.
