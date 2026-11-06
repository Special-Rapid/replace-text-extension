[日本語](README-ja.md)

# Text Replace Extension

A Chrome-compatible browser extension that replaces text on the current page.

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

Input is `unknown`, and existing checks for objects, arrays, strings, and booleans remain. Type assertions are limited to property reads after these checks, checked arrays and primitives, and the `filter(Boolean)` removal of null from rule/null values. They do not add runtime validation or guarantee that arbitrary getters or Proxies are safe stored data.

`loadSettings` reads and normalizes Chrome storage. `saveSettings` stores one normalized settings value and returns it. Chrome API failures continue to propagate to callers. Type checks include generation tools, shared processing, and settings regression tests; generation checks cover three shared outputs. Real Chrome and Store acceptance remain separate.

## Shared replacement and selection types

[Issue #6](https://github.com/Special-Rapid/replace-text-extension/issues/6) makes `text-replacer.ts` the editable source while retaining classic `text-replacer.js` and the `TextReplaceEngine` API. Existing rule defaults, null entries, URL scope, literal replacement, ASCII-only case folding, DOM targets, `contenteditable=false` boundaries, and selection-offset mapping are preserved.

Rule types express the existing optional string, boolean, and URL-array contract; settings still normalizes saved input. DOM types correspond to existing Node/HTMLElement and EventTarget guards. Assertions are limited to nonstandard target property reads and parent elements after `instanceof` checks. Types do not guarantee runtime safety for arbitrary getters, Proxies, or malformed rules. `applyRulesToText` transforms strings and preserves null/undefined according to its call contract.

Replacement, URL, selection, input-type, and editable-boundary regressions are strictly checked and executed. The screen and manifest are unchanged by that migration; real Chrome extension acceptance remains separate.

Options types are checked with `tsconfig.options.json` and fixed generation with `build-options.mts`. Shared declarations are referenced, but only root `options.js` is updated. DOM typing corresponds to fixed IDs and template selectors in bundled `options.html`; arbitrary DOM runtime validation is not added. Existing saved payloads omit rule IDs, which normalization restores after saving.

Content-script types are checked with `tsconfig.content.json` and fixed generation with `build-content.mts`. It references the three shared modules and updates only `src/content-script.js`. Types represent Node state, form state, selections, and timers while retaining existing DOM guards. History wrappers forward the existing `arguments` unchanged, adding only type connections. Storage-change values remain `unknown` until normalization. Real Chrome injection, IME, selections, and SPA acceptance remain unverified.

## Protect saving after a settings-load failure

Rule addition and saving remain disabled until initial loading, normalization, and rendering all succeed. Handlers check the same condition so a failed read cannot become an empty-settings write. Loading displays a status, and failure asks the user to reload the page. Editing and saving resume only after a manual reload succeeds in that new document. Saving legitimately empty settings remains supported.

The authoritative store is the single `chrome.storage.local.settings` value. This protection covers initialization and handlers in this document; it does not add coordination with other tabs. Success remains visible only after storage completes, and the existing ID-free payload format is preserved. Real Chrome extension verification remains separate.

## Saving controls and display support

[Issue #16](https://github.com/Special-Rapid/replace-text-extension/issues/16) also prevents duplicate writes and lost edits while saving within the same settings page. A persistent saving status is shown until completion. Saving, adding, editing, enabled/URL-scope toggles, reordering, and deletion pause during that operation. Handlers enforce the same state. Success is shown only after storage completes; failure retains the pre-save input and restores controls for retry. Existing successful-save string normalization and ID-free payloads remain unchanged. URL fields and reorder buttons retain their normal disabled conditions afterward.

This coordinates operations within this document only. It does not guarantee cross-tab conflict control, storage cancellation, timeouts, or exactly-once writes. An operation that does not settle remains pending; editing is not resumed on an assumed completion.

The UI supports a fixed light theme and Japanese. Theme/language switching is not provided, so switching, preference persistence, System tracking, and multiple-locale variants are N/A. Adding those features or reorganizing all styles is outside this change. OS `prefers-reduced-motion: reduce` suppresses button-hover and status-message movement and transitions.

`node --test tests/options.test.mts` runs the actual generated JS with minimal DOM/storage fixtures. It covers failed/pending reads, render exceptions, reload recovery, legitimate empty saves, repeated activation and all-edit rejection during delayed saves, and control restoration/retry after success, rejection, or failure. Minimal DOM tests do not prove real-browser or assistive-technology behavior. Real Chrome extension and Store acceptance remain separate.

## Settings UI

[Issue #26](https://github.com/Special-Rapid/replace-text-extension/issues/26) audits the shipped options page separately from the unmerged A/B prototype. The existing warm palette and Japanese/light-only support remain. Save is the primary action; add and reorder are secondary, and delete has a distinct danger outline. Shared spacing, heading, panel, control, and focus tokens live in `options.css`. One reserved feedback area retains both live regions without two empty message rows. URL-scope changes keep the input DOM and current values; reordering focuses the moved rule label, deletion focuses a neighboring rule, and deleting the last rule focuses Add. Storage, permissions, input replacement, and recovery semantics are unchanged. Presentation changes are a review proposal, not an adopted replacement engine or Store release.
