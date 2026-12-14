import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createContext, runInContext } from "node:vm";

const script = readFileSync(new URL("../src/shared/settings.js", import.meta.url), "utf8");
function plain(value: unknown): unknown {
  const text = JSON.stringify(value);
  return text === undefined ? undefined : JSON.parse(text);
}
function settingsPage(options: { stored?: unknown; getError?: Error; setError?: Error; fallbackId?: boolean; waitForSet?: boolean } = {}) {
  const reads: string[] = [];
  const writes: { settings: TextReplaceSettings }[] = [];
  let release: (() => void) | undefined;
  const sandbox: { TextReplaceShared?: TextReplaceSharedApi; [key: string]: unknown } = {
    crypto: options.fallbackId ? undefined : { randomUUID: () => "fixed-id" },
    Date: { now: () => 1234 },
    Math: { random: () => 0.5 },
    chrome: { storage: { local: {
      async get(key: string) {
        reads.push(key);
        if (options.getError) throw options.getError;
        return { settings: options.stored };
      },
      async set(values: { settings: TextReplaceSettings }) {
        if (options.setError) throw options.setError;
        writes.push(values);
        if (options.waitForSet) await new Promise<void>((resolve) => { release = resolve; });
      },
    } } },
  };
  runInContext(script, createContext(sandbox));
  assert.equal(typeof sandbox.TextReplaceShared, "object");
  // 検査済み生成scriptが作るAPIを、この合成VMのテストに限って参照する。
  const api = sandbox.TextReplaceShared;
  assert.ok(api);
  return { api, reads, writes, releaseSet() {
    if (!release) throw new Error("storage setは待機していません。");
    release();
  } };
}

test("新規と旧ルールで異なる省略値、設定versionとglobal APIを保つ", () => {
  const { api } = settingsPage();
  assert.equal(api.STORAGE_KEY, "settings");
  assert.equal(api.SETTINGS_VERSION, 1);
  assert.deepEqual(plain(api.createDefaultSettings()), { version: 1, rules: [] });
  const fresh = api.createEmptyRule();
  assert.equal(fresh.enabled, true);
  assert.equal(fresh.matchAllUrls, true);
  assert.equal(fresh.caseSensitive, false);
  const legacy = api.normalizeRule({ id: "legacy", enabled: true });
  assert.equal(legacy?.matchAllUrls, true);
  assert.equal(legacy?.caseSensitive, true);
  assert.deepEqual(Object.keys(api), ["STORAGE_KEY", "SETTINGS_VERSION", "DEFAULT_URL_PATTERN", "createDefaultSettings", "createEmptyRule", "loadSettings", "normalizeSettings", "normalizeRule", "saveSettings"]);
});

test("外部設定の欠落・不正と不正ルールを正規化する", () => {
  const { api } = settingsPage();
  for (const value of [undefined, null, false, true, 0, 1, "x", [], {}, { rules: [] }, { rules: "invalid" }]) {
    assert.deepEqual(plain(api.normalizeSettings(value)), { version: 1, rules: [] });
  }
  const result = api.normalizeSettings({ version: 99, rules: [null, false, "x", { id: "r", enabled: 1, label: 22, findText: 22, replaceText: false }] });
  assert.deepEqual(plain(result), { version: 1, rules: [{ id: "r", enabled: true, label: "", matchAllUrls: true, urlPatterns: [], findText: "", replaceText: "", caseSensitive: true }] });
  assert.equal(api.normalizeRule(null), null);
});

test("URL配列の文字列化・trimと明示falseを維持する", () => {
  const { api } = settingsPage();
  const rule = api.normalizeRule({ id: "r", enabled: false, matchAllUrls: false, caseSensitive: false, urlPatterns: [" https://example.com/* ", " ", null, 12] });
  assert.deepEqual(plain(rule?.urlPatterns), ["https://example.com/*", "null", "12"]);
  assert.equal(rule?.enabled, false);
  assert.equal(rule?.matchAllUrls, false);
  assert.equal(rule?.caseSensitive, false);
});

test("storageの固定keyから読み、旧保存データを正規化する", async () => {
  const view = settingsPage({ stored: { rules: [{ id: "saved", enabled: true }] } });
  const result = await view.api.loadSettings();
  assert.deepEqual(view.reads, ["settings"]);
  assert.equal(result.rules[0]?.id, "saved");
  assert.equal(result.rules[0]?.caseSensitive, true);
  assert.equal(view.writes.length, 0);
});

test("正規化した設定1件を保存し、保存完了後に同じ値を返す", async () => {
  const view = settingsPage({ waitForSet: true });
  let settled = false;
  const pending = view.api.saveSettings({ rules: [{ id: "save", enabled: true, caseSensitive: false }] });
  void pending.then(() => { settled = true; });
  await Promise.resolve();
  assert.equal(settled, false);
  assert.equal(view.writes.length, 1);
  assert.ok(view.writes[0]);
  assert.deepEqual(Object.keys(view.writes[0]), ["settings"]);
  view.releaseSet();
  const result = await pending;
  assert.equal(view.writes[0].settings, result);
  assert.equal(result.version, 1);
  assert.equal(result.rules[0]?.caseSensitive, false);
});

test("Chrome storageの読込み・保存失敗を呼出元へ伝播する", async () => {
  const getError = new Error("storage get failure");
  const setError = new Error("storage set failure");
  await assert.rejects(settingsPage({ getError }).api.loadSettings(), (error: unknown) => error === getError);
  await assert.rejects(settingsPage({ setError }).api.saveSettings({ rules: [] }), (error: unknown) => error === setError);
});

test("UUIDがない環境では既存の時刻・乱数ID形式を使う", () => {
  assert.equal(settingsPage().api.createEmptyRule().id, "fixed-id");
  assert.equal(settingsPage({ fallbackId: true }).api.createEmptyRule().id, "rule-1234-8");
});
