import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  copyFile,
  mkdir,
  mkdtemp,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type BrowserContext, type Page } from "playwright";

const output = "output/browser";
// No background worker is declared. Chromium derives unpacked IDs from
// the canonical path (components/crx_file/id_util.cc).
function optionsPage(root: string) {
  const hash = createHash("sha256")
    .update(root, process.platform === "win32" ? "utf16le" : "utf8")
    .digest("hex");
  const id = Array.from(hash.slice(0, 32), (c) =>
    String.fromCharCode(97 + parseInt(c, 16)),
  ).join("");
  return "chrome-extension://" + id + "/options.html";
}
const origin = "http://127.0.0.1:35913";
const fixture =
  '<!doctype html><html lang="en"><meta charset="utf-8"><title>Rule test</title>' +
  "<style>body{font:18px/1.5 system-ui;max-width:30rem;margin:2rem auto;padding:0 1rem}input,textarea,[contenteditable]{font:inherit;width:96%;display:block;margin:.4em 0}label{display:block;margin-top:.7em;font-size:14px}</style>" +
  '<main><h1 id="title">Blue sky</h1><a id="link" href="/out/blue">Blue link</a><p id="live">Blue lake</p>' +
  '<label>Field<input id="field" value="Blue field"></label><label>Notes<textarea>Blue text</textarea></label>' +
  '<label>Read only<input readonly value="Blue lock"></label><label>Disabled<input disabled value="Blue disabled"></label>' +
  '<label>Password<input type="password" value="Blue"></label><div contenteditable="true">Blue edit</div><section></section></main></html>';

async function configure(context: BrowserContext, options: string) {
  const page = await context.newPage();
  await page.goto(options);
  const rule = (name: string) =>
    page.locator('#rules-list [data-field="' + name + '"]');
  assert.equal(await rule("findText").count(), 0);
  await page.locator("#add-rule-button").click();
  await rule("matchAllUrls").uncheck();
  await rule("urlPatterns").fill("http://127.0.0.1/in/*");
  await rule("findText").fill("Blue");
  await rule("replaceText").fill("Silver");
  await page.locator("#save-button").click();
  await page.getByText("ルールを保存しました。", { exact: true }).waitFor();
  await page.reload();
  assert.equal(await rule("findText").inputValue(), "Blue");
  assert.equal(await rule("replaceText").inputValue(), "Silver");
  assert.equal(await rule("matchAllUrls").isChecked(), false);
  assert.equal(await rule("urlPatterns").inputValue(), "http://127.0.0.1/in/*");
  await page.screenshot({ path: join(output, "rule.png") });
  await page.close();
}

async function addGlobalRule(context: BrowserContext, options: string) {
  const page = await context.newPage();
  await page.goto(options);
  const part = (name: string) =>
    page.locator('#rules-list [data-field="' + name + '"]').last();
  await part("findText").waitFor();
  await page.locator("#add-rule-button").click();
  await part("matchAllUrls").check();
  await part("findText").fill("Green");
  await part("replaceText").fill("Gold");
  await page.locator("#save-button").click();
  await page.getByText("ルールを保存しました。", { exact: true }).waitFor();
  await page.reload();
  assert.equal(await part("findText").inputValue(), "Green");
  assert.equal(await part("replaceText").inputValue(), "Gold");
  assert.equal(await part("matchAllUrls").isChecked(), true);
  await page.screenshot({ path: join(output, "combined.png") });
  await page.close();
}

async function state(page: Page, color: string) {
  await page.waitForFunction(
    (c) =>
      document.querySelector("#title")?.textContent === c + " sky" &&
      document.querySelector<HTMLInputElement>("#field")?.value ===
        c + " field",
    color,
    { timeout: 3500 },
  );
  assert.equal(await page.locator("#link").textContent(), color + " link");
  assert.equal(await page.locator("#link").getAttribute("href"), "/out/blue");
  assert.equal(await page.locator("textarea").inputValue(), color + " text");
  assert.equal(
    await page.locator("[contenteditable]").textContent(),
    color + " edit",
  );
  assert.equal(await page.locator("[readonly]").inputValue(), "Blue lock");
  assert.equal(await page.locator("[disabled]").inputValue(), "Blue disabled");
  assert.equal(await page.locator("[type=password]").inputValue(), "Blue");
}

async function dynamicFields(page: Page) {
  await page.evaluate(() => {
    const group = document.createElement("fieldset");
    group.disabled = true;
    group.innerHTML =
      '<legend><input id="legend-field" value="Blue label"></legend>' +
      '<input id="locked-field" value="Blue locked">' +
      '<textarea id="locked-notes">Blue notes</textarea>';
    const regular = document.createElement("input");
    regular.id = "regular-field";
    regular.value = "Blue regular";
    document.body.append(group, regular);
  });
  for (const color of ["Silver", "Blue", "Silver"]) {
    if (color === "Blue") {
      await page.evaluate(() => history.pushState(null, "", "/out/fields"));
    } else if (page.url().endsWith("/out/fields")) {
      await page.goBack();
    }
    await page.waitForFunction(
      (c) => document.querySelector<HTMLInputElement>("#regular-field")?.value === c + " regular",
      color,
    );
    assert.equal(await page.locator("#legend-field").inputValue(), color + " label");
    assert.equal(await page.locator("#locked-field").inputValue(), "Blue locked");
    assert.equal(await page.locator("#locked-notes").inputValue(), "Blue notes");
  }
}

async function exercise(context: BrowserContext) {
  const page = await context.newPage();
  await page.goto(origin + "/in/initial");
  await state(page, "Silver");
  await page.screenshot({ path: join(output, "inside.png") });
  // No DOM mutations are allowed to trigger a second scan on our behalf.
  await page.evaluate(() => history.pushState({ step: 1 }, "", "/out/pushed"));
  console.log("Checking URL-only pushState", page.url());
  await state(page, "Blue");
  await page.screenshot({ path: join(output, "outside.png") });
  await page.evaluate(() =>
    history.replaceState(
      { step: 2 },
      "",
      new URL("/in/replaced", location.href),
    ),
  );
  await state(page, "Silver");
  await page.evaluate(() => history.replaceState(null, "", "/out/replaced"));
  await state(page, "Blue");
  await page.evaluate(() => history.pushState(null, "", "/in/pushed"));
  await state(page, "Silver");
  await page.goBack();
  await state(page, "Blue");
  await page.goForward();
  await state(page, "Silver");
  return page;
}

// Cross the rule boundary and edit before the pending full scan can run.
// Keep the same DOM nodes. A re-render would discard their replacement state.
async function transitionEdits(page: Page) {
  const results = [];
  for (const mode of ["append", "overwrite", "compose"] as const) {
    await page.goto(origin + "/in/" + mode);
    await state(page, "Silver");
    const editor = page.locator("[contenteditable]");
    await editor.evaluate((root) =>
      root.append(document.createTextNode(" Blue aside")),
    );
    await page.waitForFunction(
      () =>
        document.querySelector("[contenteditable]")?.textContent ===
        "Silver edit Silver aside",
    );
    const immediate = await page.evaluate((mode) => {
      const field = document.querySelector<HTMLInputElement>("#field");
      const notes = document.querySelector("textarea");
      const editor = document.querySelector<HTMLElement>("[contenteditable]");
      const first = editor?.firstChild;
      const selection = getSelection();
      if (!field || !notes || !editor || !first || !selection)
        throw new Error("Missing editable");
      const compose = mode === "compose";
      const edit = (el: Element, data: string) => {
        el.dispatchEvent(
          new InputEvent("input", {
            bubbles: true,
            inputType: compose ? "insertCompositionText" : "insertText",
            isComposing: compose,
            data,
          }),
        );
        if (!compose) return;
        el.dispatchEvent(new Event("change", { bubbles: true }));
        const pending =
          el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement
            ? el.value
            : el.firstChild?.nodeValue;
        if (!pending?.startsWith("Silver"))
          throw new Error("Changed uncommitted input");
        el.dispatchEvent(
          new CompositionEvent("compositionend", { bubbles: true, data }),
        );
      };
      if (compose) {
        for (const el of [field, notes, editor])
          el.dispatchEvent(
            new CompositionEvent("compositionstart", { bubbles: true }),
          );
      }
      history.pushState({}, "", "/out/" + mode);
      const values = [];
      for (const el of [field, notes]) {
        el.focus();
        const data = mode === "overwrite" ? el.value : "!";
        el.value = mode === "overwrite" ? data : el.value + data;
        el.setSelectionRange(el.value.length, el.value.length);
        edit(el, data);
        values.push([el.value, el.selectionStart, el.selectionEnd]);
      }
      editor.focus();
      const data = mode === "overwrite" ? (first.nodeValue ?? "") : "!";
      first.nodeValue = mode === "overwrite" ? data : first.nodeValue + data;
      selection.collapse(first, first.nodeValue.length);
      edit(editor, data);
      return values;
    }, mode);
    await page.waitForFunction(
      () => document.querySelector("#title")?.textContent === "Blue sky",
    );
    const settled = await page.evaluate(() => {
      const editor = document.querySelector("[contenteditable]");
      const selection = getSelection();
      return [
        document.querySelector<HTMLInputElement>("#field")?.value,
        document.querySelector("textarea")?.value,
        editor?.textContent,
        selection?.anchorNode === editor?.firstChild,
        selection?.anchorOffset,
        selection?.focusOffset,
      ];
    });
    results.push({ mode, immediate, settled });
  }
  for (const { mode, immediate, settled } of results) {
    const expected = (word: string) =>
      mode === "overwrite" ? "Silver " + word : "Blue " + word + "!";
    const caret = expected("edit").length;
    assert.deepEqual(
      immediate,
      ["field", "text"].map((word) => [
        expected(word),
        expected(word).length,
        expected(word).length,
      ]),
      mode + " inputs " + JSON.stringify(results),
    );
    assert.deepEqual(
      settled,
      [
        expected("field"),
        expected("text"),
        expected("edit") + " Blue aside",
        true,
        caret,
        caret,
      ],
      mode + " editable",
    );
  }
  await page.goto(origin + "/in/new");
  await state(page, "Silver");
  return results;
}

async function transitionUnfocused(page: Page) {
  const results = [];
  for (const where of ["none", "parent", "no-data", "ambiguous"] as const) {
    await page.goto(origin + "/in/" + where);
    await state(page, "Silver");
    const editor = page.locator("[contenteditable]");
    await editor.evaluate((root) =>
      root.append(document.createTextNode(" Blue aside")),
    );
    await page.waitForFunction(
      () => document.querySelector("[contenteditable]")?.textContent ===
        "Silver edit Silver aside",
    );
    const value = await editor.evaluate((root, where) => {
      const first = root.firstChild;
      const selection = getSelection();
      if (!first?.nodeValue || !selection) throw new Error("Missing editor");
      history.replaceState(null, "", "/out/" + where);
      if (where === "parent") selection.collapse(root, 1);
      else selection.removeAllRanges();
      const data = first.nodeValue;
      // A same-value DOM write can be observed even with no active range.
      if (where !== "ambiguous") first.nodeValue = data;
      root.dispatchEvent(new InputEvent("input", {
        inputType: "insertText", bubbles: true,
        data: where === "no-data" || where === "ambiguous" ? null : data,
      }));
      return root.textContent;
    }, where);
    await page.waitForFunction(
      () => document.querySelector("#title")?.textContent === "Blue sky",
    );
    const settled = await editor.textContent();
    results.push({ where, value, settled });
  }
  for (const { where, value, settled } of results) {
    const expected = where === "ambiguous" ? "Silver edit Silver aside" : "Silver edit Blue aside";
    assert.equal(value, expected, JSON.stringify(results));
    assert.equal(settled, expected, JSON.stringify(results));
  }
  return results;
}

async function transitionSelection(page: Page) {
  await page.goto(origin + "/in/selection");
  await state(page, "Silver");
  await page.locator("[contenteditable]").evaluate((root) => {
    if (!root.firstChild) throw new Error("No text node");
    root.firstChild.nodeValue = "Blue edit Blue";
  });
  await page.waitForFunction(
    () => document.querySelector("[contenteditable]")?.textContent === "Silver edit Silver",
  );
  const ranges = await page.evaluate(() => {
    const field = document.querySelector<HTMLInputElement>("#field");
    const root = document.querySelector<HTMLElement>("[contenteditable]");
    const node = root?.firstChild;
    const selection = getSelection();
    if (!field || !root || !node?.nodeValue || !selection)
      throw new Error("Missing selection");
    const before = () =>
      new InputEvent("beforeinput", {
        bubbles: true,
        cancelable: true,
        inputType: "insertText",
        data: "dawn",
      });
    field.focus();
    field.setSelectionRange(7, 12, "backward");
    history.replaceState(null, "", "/out/selection");
    field.dispatchEvent(before());
    const a = [
      field.value,
      field.selectionStart,
      field.selectionEnd,
      field.selectionDirection,
    ];
    field.setRangeText(
      "dawn",
      field.selectionStart ?? 0,
      field.selectionEnd ?? 0,
      "end",
    );
    field.dispatchEvent(
      new InputEvent("input", {
        bubbles: true,
        inputType: "insertText",
        data: "dawn",
      }),
    );
    field.dispatchEvent(new Event("change", { bubbles: true }));
    root.focus();
    selection.setBaseAndExtent(node, 11, node, 7);
    root.dispatchEvent(before());
    return [
      a,
      [
        node.nodeValue,
        selection.anchorOffset,
        selection.focusOffset,
        selection.toString(),
      ],
    ];
  });
  assert.deepEqual(ranges, [
    ["Blue field", 5, 10, "backward"],
    ["Blue edit Blue", 9, 5, "edit"],
  ]);
  await page.waitForFunction(
    () => document.querySelector("#title")?.textContent === "Blue sky",
  );
  assert.equal(await page.locator("#field").inputValue(), "Blue dawn");
  assert.equal(await page.evaluate(() => getSelection()?.toString()), "edit");
  await page.screenshot({ path: join(output, "selection.png") });
  await page.goto(origin + "/in/typing");
  await state(page, "Silver");
  return ranges;
}

async function rapidRoutes(page: Page) {
  await page.goto(origin + "/in/rapid");
  await state(page, "Silver");
  const editor = page.locator("[contenteditable]");
  await editor.evaluate((root) => {
    root.replaceChildren(document.createTextNode("Blue Green edit Blue"));
  });
  await page.waitForFunction(
    () => document.querySelector("[contenteditable]")?.textContent === "Silver Gold edit Silver",
  );
  const ranges = await editor.evaluate((root) => {
    const selection = getSelection();
    const node = root.firstChild;
    if (!selection || !node) throw new Error("No text node");
    selection.setBaseAndExtent(node, 16, node, 12);
    history.pushState({}, "", "/out/first");
    history.replaceState({}, "", "/in/second");
    history.pushState({}, "", "/out/third");
    root.dispatchEvent(new InputEvent("beforeinput", {
      bubbles: true, inputType: "insertText", data: "new",
    }));
    return [node.nodeValue, selection.anchorOffset, selection.focusOffset, selection.toString()];
  });
  assert.deepEqual(ranges, ["Blue Gold edit Blue", 14, 10, "edit"]);
  await page.waitForFunction(
    () => document.querySelector("#title")?.textContent === "Blue sky",
  );
  assert.equal(await page.evaluate(() => getSelection()?.toString()), "edit");
  await page.keyboard.type("new");
  assert.equal(await editor.textContent(), "Blue Gold new Blue");
  await page.screenshot({ path: join(output, "combined-edit.png") });
  return ranges;
}

async function delayedCommit(page: Page) {
  await page.goto(origin + "/in/composing");
  await state(page, "Silver");
  const editor = page.locator("[contenteditable]");
  await editor.evaluate((root) => root.append(document.createTextNode("Blue edit")));
  await page.waitForFunction(
    () => document.querySelector("[contenteditable]")?.textContent === "Silver editSilver edit",
  );
  await editor.evaluate((root) => {
    const first = root.firstChild;
    const other = root.lastChild;
    if (!first || !other) throw new Error("Missing sibling");
    root.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    history.pushState({}, "", "/out/committing");
    first.nodeValue = "Silver edit";
    getSelection()?.collapse(other, 6);
    root.dispatchEvent(new InputEvent("input", {
      bubbles: true, isComposing: true, inputType: "insertCompositionText", data: "Silver edit",
    }));
  });
  // A separate DOM update confirms that the deferred full scan has run.
  await page.waitForFunction(
    () => document.querySelector("#title")?.textContent === "Blue sky",
  );
  assert.equal(await editor.textContent(), "Silver editSilver edit");
  const result = await editor.evaluate((root) => {
    root.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "Silver edit" }));
    return [root.firstChild?.nodeValue, root.lastChild?.nodeValue, getSelection()?.focusOffset];
  });
  assert.deepEqual(result, ["Silver edit", "Blue edit", 4]);
  return result;
}

async function dynamic(page: Page) {
  const expectField = async (value: string) => {
    await page.waitForFunction(
      (s) => document.querySelector<HTMLInputElement>("#field")?.value === s,
      value,
      { timeout: 3500 },
    );
  };
  const samples: string[] = [];
  for (const match of [false, true]) {
    // An input can fire during the same task as a route change. A delayed
    // DOM scan cannot repair an incorrect value already read by the page.
    const immediate = await page.evaluate((inside) => {
      const target = document.querySelector<HTMLInputElement>("#field");
      if (!target) throw new Error("No field");
      history.replaceState(
        { inside },
        "",
        inside ? "/in/typing" : "/out/typing",
      );
      target.focus();
      target.value = "Blue draft";
      target.setSelectionRange(4, 4);
      target.dispatchEvent(
        new InputEvent("input", { bubbles: true, inputType: "insertText" }),
      );
      return { text: target.value, caret: target.selectionStart };
    }, match);
    assert.deepEqual(
      immediate,
      match
        ? { text: "Silver draft", caret: 6 }
        : { text: "Blue draft", caret: 4 },
    );
    samples.push(immediate.text);
  }
  await page.evaluate(() => {
    const live = document.querySelector("#live")?.firstChild;
    const host = document.querySelector("section");
    if (!live || !host) throw new Error("Missing paragraph");
    live.nodeValue = "Blue river";
    const button = document.createElement("button");
    button.textContent = "Blue button";
    host.append(button);
  });
  await page.waitForFunction(
    () =>
      document.querySelector("#live")?.textContent === "Silver river" &&
      document.querySelector("section button")?.textContent === "Silver button",
  );
  await page.locator("#field").evaluate((el: HTMLInputElement) => {
    el.value = "Blue scripted";
  });
  await expectField("Silver scripted");
  const input = page.locator("#field");
  await input.fill("");
  await page.keyboard.type("Blue");
  await expectField("Silver");
  await input.evaluate((el: HTMLInputElement) => {
    el.dispatchEvent(
      new CompositionEvent("compositionstart", { bubbles: true }),
    );
    el.value = "Blue 未確定";
    el.dispatchEvent(
      new InputEvent("input", { bubbles: true, isComposing: true }),
    );
  });
  assert.equal(await input.inputValue(), "Blue 未確定");
  await input.evaluate((el: HTMLInputElement) =>
    el.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true })),
  );
  await expectField("Silver 未確定");
  const editor = page.locator("[contenteditable]");
  await editor.fill("Blue note");
  await page.waitForFunction(
    () =>
      document.querySelector("[contenteditable]")?.textContent ===
      "Silver note",
  );
  await page.screenshot({ path: join(output, "dynamic.png") });
  await page.evaluate(() => history.pushState(null, "", "/out/finished"));
  await expectField("Blue 未確定");
  await page.waitForFunction(
    () =>
      document.querySelector("section button")?.textContent === "Blue button",
  );
  assert.equal(await page.locator("#live").textContent(), "Blue river");
  assert.equal(await editor.textContent(), "Blue note");
  assert.equal(await page.locator("#link").getAttribute("href"), "/out/blue");
  await page.screenshot({ path: join(output, "restored.png") });
  return samples;
}

await mkdir(output, { recursive: true });
const parent = await mkdtemp(join(tmpdir(), "replacement-test-"));
try {
  const root = join(await realpath(parent), "extension");
  await mkdir(join(root, "src", "shared"), { recursive: true });
  for (const file of [
    "manifest.json",
    "options.html",
    "options.js",
    "options.css",
    "src/shared/match-pattern.js",
    "src/shared/settings.js",
    "src/shared/text-replacer.js",
    "src/content-script.js",
  ])
    await copyFile(file, join(root, file));
  const context = await chromium.launchPersistentContext(
    join(parent, "profile"),
    {
      channel: "chromium",
      headless: true,
      locale: "ja-JP",
      viewport: { width: 820, height: 930 },
      args: ["--disable-extensions-except=" + root, "--load-extension=" + root],
    },
  );
  try {
    const errors: string[] = [];
    context.setDefaultTimeout(7000);
    context.on("page", (p) =>
      p.on("pageerror", (e) =>
        errors.push(e.name + " " + e.message.slice(0, 80)),
      ),
    );
    await context.route(/^https?:/, (route) => {
      const url = new URL(route.request().url());
      if (
        url.origin === origin &&
        route.request().resourceType() === "document"
      )
        return route.fulfill({
          contentType: "text/html; charset=utf-8",
          body: fixture,
        });
      if (url.origin === origin && url.pathname === "/favicon.ico")
        return route.fulfill({ status: 204 });
      errors.push("Unexpected request to " + url.hostname);
      return route.abort();
    });
    await configure(context, optionsPage(root));
    const page = await exercise(context);
    await dynamicFields(page);
    const runs = [];
    for (const rules of ["scoped", "combined"]) {
      if (rules === "combined") await addGlobalRule(context, optionsPage(root));
      const transitions = await transitionEdits(page);
      const unfocused = await transitionUnfocused(page);
      const ranges = await transitionSelection(page);
      const composition = await delayedCommit(page);
      runs.push({ rules, transitions, unfocused, ranges, composition });
    }
    const rapid = await rapidRoutes(page);
    await page.goto(origin + "/in/typing");
    await state(page, "Silver");
    const observed = await dynamic(page);
    assert.deepEqual(errors, []);
    await writeFile(
      join(output, "results.json"),
      JSON.stringify(
        { lastURL: page.url(), runs, rapid, observed, errors },
        null,
        2,
      ) + "\n",
    );
  } finally {
    await context.close();
  }
} finally {
  await rm(parent, { recursive: true, force: true });
}
