# Source-preserving display A/B prototype

This prototype supports the design choice in Issue #19. A places a read-only layer over an artificial source page; B shows the same content in a separate reading pane. It does not assign variants automatically, collect analytics, or send data externally. It is not integrated into the extension and does not change the manifest, content-script, or storage contract. The shipped source-writing bug remains unresolved.

## Start and switch variants

Run these commands from the repository root with the existing development dependencies installed. Only if they are missing, use the existing `npm ci --ignore-scripts` setup step first. Do not switch the global Node installation or install a new browser for this prototype.

```sh
node node_modules/typescript/bin/tsc -p prototypes/display-ab/tsconfig.json
python3 prototypes/display-ab/serve.py
```

Open `http://127.0.0.1:8798/prototypes/display-ab/` and switch A/B with the display-mode radio buttons. The dedicated server listens only on loopback port 8798 and serves four allowlisted files. Stop it with `Ctrl+C` in its terminal. If the port is already in use, do not stop another process; check which process owns it.

- Both variants: changing the search or replacement text updates the complete replacement view. Long replacements are neither truncated nor skipped because of their length. The reading pane scrolls vertically.
- A: select `原文を編集する` to return to the original form, then `置換表示に戻る` to restore the overlay. Editing and reading are explicit modes.
- B: edit the source on the left (above on narrow screens) while reading the replacement on the right (below).
- `本文を1段落追加する` simulates a DOM update by the artificial site. `原文保持を検査する` renders both variants while preserving current input and the source DOM, then checks FormData and source-element retention.
- Mock saving runs on input and source-DOM updates; mock submission uses the form button. Inspect results in the details section. No HTTP submission occurs, and reloading discards the results.

## Implementation and limitations

The display code does not write to nodes or values below the original `#original` element. It reads source nodes without moving or replacing them, applies the existing pure replacement engine, and renders into `#preview` outside the source area using `textContent`. It does not execute input as HTML. Display hosts and comparison controls sit outside the artificial source fixture. A applies `inert` to the outer wrapper, so it does not enter the source `innerHTML`. This does not guarantee that the entire document structure stays unchanged or that arbitrary sites will not save the outer wrapper.

Both variants map body text, input values, and rich-text notes into the same plain-text reading model. They do not reproduce original bold formatting, links, buttons, or arbitrary site layouts and events. A wraps long replacements within its own display layer, so its character positions differ from those on the source page. Rather than hiding this mismatch with click-through behavior or fake editable fields, A makes the source form inert while reading and provides an explicit return to editing. This is a prototype UX choice, not an adopted production feature restriction.

The reading pane exposes replacement text for selection and reading; the source editor exposes the original text. The prototype does not overwrite the clipboard. It defers reading-pane updates during composition and refreshes after composition ends. Source and reading-pane scroll positions are independent. Updates are coalesced with requestAnimationFrame, but the full source is read again on each update, so general support for very large pages is unproven. Only the fixed artificial fixture is used; real sites and user data are not read.

## Verification

The browser regression uses an already-installed ego-browser. Start the server, then run this from the repository root. It does not clear existing browser state and uses only the dedicated prototype TaskSpace.

```sh
ego-browser nodejs < prototypes/display-ab/browser-regression.mjs
```

The 21 checks cover A/B switching, original-node identity including Text nodes, original HTML/text/value/FormData, complete long replacements and vertical scrolling, simulated composition events, dynamic body/editable updates, mock autosave and submission, DOM selection, A focus/inert behavior, B concurrent editing, and empty search/replacement. Repeated runs reload the artificial fixture. The CLI script leaves its TaskSpace available for subsequent visual checks; after those checks, call `finish({ keep: [] })` on that same TaskSpace to close it.

Check generated-JS consistency with:

```sh
node node_modules/typescript/bin/tsc -p prototypes/display-ab/tsconfig.json --outFile /tmp/replace-ab-generated.js
cmp prototypes/display-ab/prototype.js /tmp/replace-ab-generated.js
git diff --check
```

All 21 checks passed in the ego-browser artificial fixture on 2026-10-23. The initial save comparison failed because the test compared different JSON key structures; the test was corrected and rerun. The final regression after locale separation also passed all 21 checks.

In the visual comparison, both A and B wrapped complete content at 390px viewport width and 200% text size. Document client/scroll widths were both 375px; the reading pane was 294px wide with no horizontal overflow. Keyboard input followed by Tab moved from the memo to the rich-text memo while retaining the value. The AX tree exposed two condition textboxes in A reading mode and those two plus three source textboxes in B; A's covered source inputs were excluded from interaction and accessibility exposure. Actual screen-reader speech, OS IME, and OS clipboard behavior remain unverified. DOM selection and simulated composition are not real-device evidence.

With the same artificial source of 256 characters expanded to 32,114 displayed characters, 20 synchronous read/replacement/DOM-construction samples per variant measured A median 0.1ms / maximum 0.2ms and B median 0.1ms / maximum 0.9ms. These are not paint/layout, input-latency, memory, or real-site performance measurements and do not establish a winning variant. The first measurement, which waited through many rAF callbacks, hit the tool's 15-second timeout; the tab was reloaded to discard the unfinished evaluation before limiting measurement to synchronous work.

## UI scope

U2. The original options UI is unchanged; this is a new surface for an artificial site and comparison controls. Comparison, source protection, focus/inert behavior, complete-content access, large-text/narrow-screen support, and state retention are the main acceptance criteria (PUR/FRM/ACC/RSP/TRU/REV). Colors, type, and spacing use prototype-specific semantic tokens. Existing options CSS belongs to a separate product surface and is not reused; native radio/button/fieldset/details controls are preferred. Japanese is the only locale: locale.ts is authoritative for dynamic strings and index.html for static strings. Theme/language switching is not provided and is N/A. Technical measurements and saved payloads are placed in details because they support development comparisons. Mock-save results are themselves the inspection target, so they remain in the details section rather than disappearing in a short-lived toast.
