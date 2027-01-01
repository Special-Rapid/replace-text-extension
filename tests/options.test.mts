import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createContext, runInContext } from "node:vm";

const html = readFileSync(new URL("../options.html", import.meta.url), "utf8");
const scripts = ["src/shared/match-pattern.js", "src/shared/settings.js", "options.js"]
  .map((path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8"));
const plain = (value: unknown): unknown => JSON.parse(JSON.stringify(value));
const existing = { version: 1, rules: [{ id: "kept", enabled: true, label: "保存済み", findText: "foo", replaceText: "bar", matchAllUrls: true, urlPatterns: [], caseSensitive: false }] };

// 実際の生成scriptとstorageの入出力を検証する最小DOM。実ブラウザーの代用とはしない。
class Element {
  disabled = false;
  hidden = false;
  value = "";
  checked = false;
  textContent = "";
  className = "";
  dataset: Record<string, string> = {};
  children: Element[] = [];
  fields = new Map<string, Element>();
  listeners = new Map<string, () => unknown>();
  classList = { add() {}, remove() {}, toggle() {} };
  set innerHTML(_value: string) { this.children = []; }
  addEventListener(name: string, action: () => unknown) { this.listeners.set(name, action); }
  emit(name: string) { return this.listeners.get(name)?.(); }
  append(child: Element) { this.children.push(child); }
  replaceChildren(...children: Element[]) { this.children = children; }
  closest() { return new Element(); }
  focus() {}
  querySelector(selector: string) {
    const prior = this.fields.get(selector);
    if (prior) return prior;
    const next = new Element();
    this.fields.set(selector, next);
    return next;
  }
  querySelectorAll() { return this.children.map((child) => child.querySelector(".rule-card")); }
}

type Store = { data: unknown; getError?: boolean; setError?: boolean; calls: unknown[]; commits: number };
function store(): Store { return { data: plain(existing), calls: [], commits: 0 }; }
function page(saved: Store, options: { pendingGet?: Promise<unknown>; pendingSet?: Promise<void>; renderError?: boolean; invalidTemplate?: boolean } = {}) {
  const elements = new Map<string, Element>();
  for (const id of ["add-rule-button", "save-button", "status-message", "error-message", "rules-list", "rule-template"]) {
    const element = new Element();
    const tag = html.match(new RegExp(`<button[^>]*id="${id}"[^>]*>`))?.[0] || "";
    element.disabled = /\bdisabled\b/.test(tag);
    elements.set(id, element);
  }
  const element = (id: string) => {
    const target = elements.get(id);
    if (!target) throw new Error("Missing fixture element " + id);
    return target;
  };
  const template = Object.assign(element("rule-template"), { content: {
    cloneNode() {
      if (options.renderError) throw new Error("表示失敗fixture");
      if (options.invalidTemplate) return {};
      return new Element();
    },
  } });
  const events = new Map<string, () => unknown>();
  const context = createContext({
    HTMLElement: Element, HTMLInputElement: Element, HTMLButtonElement: Element,
    HTMLTextAreaElement: Element, HTMLTemplateElement: Element, DocumentFragment: Element,
    document: {
      getElementById: (id: string) => id === "rule-template" ? template : element(id),
      addEventListener: (name: string, action: () => unknown) => events.set(name, action),
      createElement: () => new Element(),
    },
    setTimeout: () => 1, clearTimeout() {},
    chrome: { storage: { local: {
      async get(key: string) {
        assert.equal(key, "settings");
        if (saved.getError) throw new Error("読込失敗fixture");
        return { settings: options.pendingGet ? await options.pendingGet : saved.data };
      },
      async set(value: { settings: unknown }) {
        saved.calls.push(plain(value));
        if (options.pendingSet) await options.pendingSet;
        if (saved.setError) throw new Error("保存失敗fixture");
        saved.data = plain(value.settings);
        saved.commits++;
      },
    } } },
  });
  for (const script of scripts) runInContext(script, context);
  const start = events.get("DOMContentLoaded");
  assert.ok(start);
  return { element, rule: (index: number) => {
    const node = element("rules-list").children[index];
    assert.ok(node, 'Missing rule ' + index);
    return node;
  }, start, save: () => element("save-button").emit("click"), add: () => element("add-rule-button").emit("click") };
}

test("初期HTMLから読込中まで保存・追加を抑止し、直接eventでも既存値を書かない", async () => {
  const saved = store();
  let release!: (value: unknown) => void;
  const pendingGet = new Promise<unknown>((resolve) => { release = resolve; });
  const view = page(saved, { pendingGet });
  assert.equal(view.element("save-button").disabled, true);
  assert.equal(view.element("add-rule-button").disabled, true);
  const pending = view.start();
  assert.match(view.element("status-message").textContent, /読み込んでいます/);
  await view.save(); await view.save(); view.add();
  assert.deepEqual(saved.data, existing);
  assert.equal(saved.calls.length, 0);
  assert.equal(view.element("rules-list").children.length, 0);
  release(saved.data);
  await pending;
  assert.equal(view.element("save-button").disabled, false);
  assert.equal(view.element("add-rule-button").disabled, false);
  assert.equal(view.element("status-message").textContent, "");
  await view.save();
  assert.equal(saved.commits, 1);
  assert.deepEqual(saved.calls, [{ settings: { version: 1, rules: existing.rules.map(({ id: _id, ...rule }) => rule) } }]);
});

test("読込失敗後の直接保存・追加を拒否し、空設定や成功表示で既存値を上書きしない", async () => {
  const saved = store(); saved.getError = true;
  const view = page(saved); await view.start();
  await view.save(); await view.save(); view.add();
  assert.equal(saved.calls.length, 0);
  assert.deepEqual(saved.data, existing);
  assert.equal(view.element("save-button").disabled, true);
  assert.equal(view.element("add-rule-button").disabled, true);
  assert.equal(view.element("rules-list").children.length, 0);
  assert.match(view.element("error-message").textContent, /再読み込み/);
  assert.equal(view.element("status-message").textContent, "");
  assert.match(view.element("error-message").textContent, /読み込みに失敗/);
});

test("表示中の例外でも読込成功扱いにせず保存を拒否する", async () => {
  const saved = store(); const view = page(saved, { renderError: true });
  await view.start(); await view.save();
  assert.equal(saved.calls.length, 0);
  assert.deepEqual(saved.data, existing);
  assert.equal(view.element("save-button").disabled, true);
});

test("an invalid template cannot enable saving or replace stored rules", async () => {
  const saved = store();
  const view = page(saved, { invalidTemplate: true });
  await view.start();
  await view.save();
  assert.equal(view.element("save-button").disabled, true);
  assert.equal(saved.calls.length, 0);
  assert.deepEqual(saved.data, existing);
  assert.match(view.element("error-message").textContent, /読み込みに失敗/);
});

test("失敗画面の再読込後、設定読込が成功した新しい画面だけ保存できる", async () => {
  const saved = store(); saved.getError = true;
  const failed = page(saved); await failed.start(); await failed.save();
  saved.getError = false;
  const reloaded = page(saved); await reloaded.start();
  assert.equal(reloaded.element("save-button").disabled, false);
  await reloaded.save();
  assert.equal(saved.commits, 1);
  assert.deepEqual(saved.data, { version: 1, rules: existing.rules.map(({ id: _id, ...rule }) => rule) });
});

test("読込成功で本当に設定がない場合の空保存は従来どおり許可する", async () => {
  const saved = store(); saved.data = undefined;
  const view = page(saved); await view.start(); await view.save();
  assert.equal(saved.commits, 1);
  assert.deepEqual(saved.data, { version: 1, rules: [] });
});

test("読込成功後の保存失敗は既存値を保持し、再試行を妨げない", async () => {
  const saved = store(); saved.setError = true;
  const view = page(saved); await view.start(); await view.save();
  assert.equal(saved.commits, 0);
  assert.deepEqual(saved.data, existing);
  assert.match(view.element("error-message").textContent, /保存に失敗/);
  assert.equal(view.element("save-button").disabled, false);
  saved.setError = false; await view.save();
  assert.equal(saved.commits, 1);
  assert.match(view.element("status-message").textContent, /保存しました/);
});

test("無効な対象URLを直すまで正本と入力を保持し、修正後に2件を優先順で保存する", async () => {
  const saved = store();
  const first = existing.rules[0];
  assert.ok(first);
  const second = {
    ...first, id: "limited", label: "限定ルール", findText: "prefix", replaceText: "",
    matchAllUrls: false, urlPatterns: ["https://example.com/old/*"],
  };
  const original = { version: 1, rules: [first, second] };
  saved.data = plain(original);
  const view = page(saved);
  await view.start();
  const firstReplacement = view.rule(0).querySelector('[data-field="replaceText"]');
  const secondPatterns = view.rule(1).querySelector('[data-field="urlPatterns"]');
  firstReplacement.value = " bar ";
  firstReplacement.emit("input");
  secondPatterns.value = "invalid pattern";
  secondPatterns.emit("input");

  await view.save();
  assert.equal(saved.calls.length, 0);
  assert.deepEqual(saved.data, original);
  assert.equal(view.element("status-message").textContent, "");
  assert.match(view.element("error-message").textContent, /限定ルール.*無効な URL パターン/u);
  assert.equal(view.element("save-button").disabled, false);
  assert.equal(view.rule(0).querySelector(".rule-errors").children.length, 0);
  assert.match(view.rule(1).querySelector(".rule-errors").children[0]?.textContent ?? "", /invalid pattern/u);
  assert.equal(view.rule(0).querySelector('[data-field="replaceText"]').value, " bar ");
  const patternsAfterError = view.rule(1).querySelector('[data-field="urlPatterns"]');
  assert.equal(patternsAfterError.value, "invalid pattern");

  const validPattern = "https://example.com/new/*";
  patternsAfterError.value = validPattern;
  patternsAfterError.emit("input");
  await view.save();
  const { id: _firstId, ...firstRecord } = first;
  const { id: _secondId, ...secondRecord } = second;
  const expected = {
    version: 1,
    rules: [
      { ...firstRecord, replaceText: " bar " },
      { ...secondRecord, urlPatterns: [validPattern] },
    ],
  };
  assert.deepEqual(saved.calls, [{ settings: expected }]);
  assert.equal(saved.commits, 1);
  assert.deepEqual(saved.data, expected);
  assert.equal(view.element("error-message").textContent, "");
  assert.match(view.element("status-message").textContent, /保存しました/u);
});

function deferredSave() {
  let release!: () => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<void>((resolve, fail) => { release = resolve; reject = fail; });
  return { promise, release, reject };
}

test("URL対象切替は入力DOMと編集済みURLを保持し、最新のルール値を保存する", async () => {
  const saved = store();
  const view = page(saved);
  await view.start();
  const originalRule = view.rule(0);
  const toggle = originalRule.querySelector('[data-field="matchAllUrls"]');
  const patterns = originalRule.querySelector('[data-field="urlPatterns"]');
  toggle.checked = false;
  toggle.emit("change");
  assert.equal(view.rule(0), originalRule);
  assert.equal(patterns.value, "https://example.com/*");
  patterns.value = "https://edited.example/*";
  patterns.emit("input");
  toggle.checked = true;
  toggle.emit("change");
  toggle.checked = false;
  toggle.emit("change");
  assert.equal(view.rule(0), originalRule);
  assert.equal(patterns.value, "https://edited.example/*");
  await view.save();
  assert.deepEqual(saved.data, {
    version: 1,
    rules: existing.rules.map(({ id: _id, ...rule }) => ({
      ...rule, matchAllUrls: false, urlPatterns: ["https://edited.example/*"],
    })),
  });
});

const editableControls = [
  '[data-field="enabled"]', '[data-field="label"]', '[data-field="matchAllUrls"]',
  '[data-field="urlPatterns"]', '[data-field="findText"]', '[data-field="replaceText"]',
  '[data-field="caseSensitive"]', '[data-action="move-up"]',
  '[data-action="move-down"]', '[data-action="remove"]',
];

test("URL検証の失敗後、全サイト適用へ戻すと不要なエラー表示を消す", async () => {
  const saved = store();
  saved.data = { version: 1, rules: [{ ...existing.rules[0], matchAllUrls: false, urlPatterns: ["bad-pattern"] }] };
  const view = page(saved);
  await view.start();
  await view.save();
  const rule = view.rule(0);
  const errors = rule.querySelector(".rule-errors");
  assert.equal(errors.hidden, false);
  assert.match(view.element("error-message").textContent, /無効な URL パターン/);
  const toggle = rule.querySelector('[data-field="matchAllUrls"]');
  toggle.checked = true;
  toggle.emit("change");
  assert.equal(view.rule(0), rule);
  assert.equal(errors.hidden, true);
  assert.equal(errors.textContent, "");
  assert.equal(view.element("error-message").textContent, "");
  await view.save();
  assert.equal(saved.commits, 1);
});

test("遅い保存中は連打・全編集を抑止し、保存snapshotとルール順を保持する", async () => {
  const saved = store();
  assert.ok(existing.rules[0]);
  const expected = { version: 1, rules: [existing.rules[0], { ...existing.rules[0], id: "second", label: "2番目", matchAllUrls: false, urlPatterns: ["https://example.com/*"] }] };
  saved.data = plain(expected);
  const gate = deferredSave(); const view = page(saved, { pendingSet: gate.promise });
  await view.start();
  const staleRule = view.rule(0);
  const saving = view.save();
  assert.match(view.element("status-message").textContent, /保存しています/);
  assert.equal(view.element("error-message").textContent, "");
  assert.equal(view.element("save-button").disabled, true);
  assert.equal(view.element("add-rule-button").disabled, true);
  for (const rule of [view.rule(0), view.rule(1)]) {
    for (const selector of editableControls) assert.equal(rule.querySelector(selector).disabled, true, selector);
    // native disabledを迂回したeventでもstateやpending表示を変更しない。
    for (const field of ["enabled", "label", "matchAllUrls", "urlPatterns", "findText", "replaceText", "caseSensitive"]) {
      const input = rule.querySelector(`[data-field="${field}"]`);
      input.value = "保存中に注入した値"; input.checked = !input.checked;
      input.emit("input"); input.emit("change");
    }
    for (const action of ["move-up", "move-down", "remove"]) rule.querySelector(`[data-action="${action}"]`).emit("click");
  }
  staleRule.querySelector('[data-field="label"]').emit("input");
  await view.save(); view.add(); await view.save();
  assert.equal(saved.calls.length, 1);
  assert.equal(saved.commits, 0);
  assert.deepEqual(saved.data, expected);
  assert.equal(view.element("rules-list").children.length, 2);
  assert.match(view.element("status-message").textContent, /保存しています/);
  gate.release(); await saving;
  assert.equal(saved.commits, 1);
  assert.deepEqual(saved.data, { version: 1, rules: expected.rules.map(({ id: _id, ...rule }) => rule) });
  assert.equal(view.rule(0).querySelector('[data-field="label"]').value, "保存済み");
  assert.equal(view.rule(1).querySelector('[data-field="label"]').value, "2番目");
  assert.equal(view.element("save-button").disabled, false);
  assert.equal(view.rule(0).querySelector('[data-field="label"]').disabled, false);
  assert.equal(view.rule(0).querySelector('[data-field="urlPatterns"]').disabled, true);
  assert.equal(view.rule(1).querySelector('[data-field="urlPatterns"]').disabled, false);
  assert.equal(view.rule(0).querySelector('[data-action="move-up"]').disabled, true);
  assert.equal(view.rule(0).querySelector('[data-action="move-down"]').disabled, false);
  assert.equal(view.rule(1).querySelector('[data-action="move-up"]').disabled, false);
  assert.equal(view.rule(1).querySelector('[data-action="move-down"]').disabled, true);
  assert.match(view.element("status-message").textContent, /保存しました/);
});

test("遅い保存の失敗後は編集中の入力を残して操作を戻し、再試行できる", async () => {
  const saved = store(); saved.setError = true;
  const gate = deferredSave(); const view = page(saved, { pendingSet: gate.promise });
  await view.start();
  const label = view.rule(0).querySelector('[data-field="label"]');
  label.value = "  失敗後も残す入力  "; label.emit("input");
  const saving = view.save(); await view.save();
  assert.equal(saved.calls.length, 1);
  assert.equal(saved.commits, 0);
  gate.release(); await saving;
  assert.deepEqual(saved.data, existing);
  assert.equal(view.rule(0).querySelector('[data-field="label"]').value, "  失敗後も残す入力  ");
  assert.equal(view.rule(0).querySelector('[data-field="label"]').disabled, false);
  assert.equal(view.element("add-rule-button").disabled, false);
  assert.equal(view.element("save-button").disabled, false);
  assert.match(view.element("error-message").textContent, /保存に失敗/);
  saved.setError = false; await view.save();
  assert.equal(saved.commits, 1);
  assert.equal(view.rule(0).querySelector('[data-field="label"]').value, "失敗後も残す入力");
  assert.match(view.element("status-message").textContent, /保存しました/);
});

test("storage promiseがrejectしてもpendingを解除し、既存値と入力を保持する", async () => {
  const saved = store(); const gate = deferredSave(); const view = page(saved, { pendingSet: gate.promise });
  await view.start(); const saving = view.save();
  gate.reject(new Error("遅延拒否fixture")); await saving;
  assert.equal(saved.commits, 0);
  assert.deepEqual(saved.data, existing);
  assert.equal(view.rule(0).querySelector('[data-field="label"]').value, "保存済み");
  assert.equal(view.element("save-button").disabled, false);
  assert.match(view.element("error-message").textContent, /保存に失敗/);
});
