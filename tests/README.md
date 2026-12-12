# Extension checks

Run these commands at the repository root with Node 22.23.4.

```sh
npm ci --ignore-scripts
npm run check
npx --no-install playwright install chromium
npm run qa:browser
```

The regular checks type-check all five projects, compare the generated scripts with the TypeScript sources, and test the generated scripts. The history tests run in an isolated Node VM, exercise both history methods with a different receiver, and check argument identity, omitted arguments, return values and thrown errors. They also exercise the visible-page polling fallback without the Navigation API.

The browser check loads the unpacked manifest and the seven files it uses in a [temporary Chromium profile](https://playwright.dev/docs/chrome-extensions). It uses the real options page. There is no service worker to discover, so the test derives the unpacked ID from the [canonical extension path](https://chromium.googlesource.com/chromium/src/+/main/components/crx_file/id_util.cc). All HTTP and HTTPS page traffic is intercepted. Only an in-memory document and an empty favicon on the test origin are allowed. A rule restricted to the test host and `/in/*` runs alone and then with a global rule in the same temporary profile. The profile and the copy of the extension are removed on exit.

[Content scripts run in an isolated world](https://developer.chrome.com/docs/extensions/develop/concepts/content-scripts). A page-only History API call can leave the DOM untouched, so the test moves between matching and excluded paths before changing text. It checks push, replace, back, forward, restoration of original text and link destinations, input in the same task as a route change, selection offsets, dynamic text and controls, script-assigned field values, and protected fields. The content script listens for [currententrychange](https://developer.mozilla.org/en-US/docs/Web/API/Navigation/currententrychange_event) where available. Delayed work and user input also check the current URL. The test edits the same nodes immediately after a route change. It distinguishes appending a character from replacing the whole value with identical text, protects an untouched sibling, and checks backward selections and composition events. It repeats rapid URL changes with both rules acting on one line. It also checks a same-value edit across tasks with two identical text nodes, a caret in the other node, and a delayed composition commit. Where an edit cannot be inferred, the script keeps the input value.

Review the synthetic screenshots and observed field values in `output/browser/`. CI retains them for six days. The composition events are simulated. This test does not cover a physical IME, browser restart, disabling the extension, a personal profile or an external website.
