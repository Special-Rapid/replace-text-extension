import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createContext, runInContext } from "node:vm";

class FakeElement extends EventTarget {
  matches(selector: string) { return selector === ":disabled" && this.disabled; }
  parentElement: FakeElement | null = null;
  isContentEditable = false;
  readOnly = false;
  disabled = false;
  attributes = new Map<string, string>();
  tagName: string;
  constructor(tagName = "div") { super(); this.tagName = tagName; }
  getAttribute(name: string): string | null { return this.attributes.get(name) ?? null; }
  closest(selector: string): FakeElement | null {
    const tags = selector.split(",").map((tag) => tag.trim());
    let current: FakeElement | null = this;
    while (current) {
      if (tags.includes(current.tagName)) return current;
      current = current.parentElement;
    }
    return null;
  }
}
class FakeInput extends FakeElement { type: string; constructor(type = "text") { super("input"); this.type = type; } }
class FakeTextarea extends FakeElement { constructor() { super("textarea"); } }
function enginePage() {
  const sandbox: { TextReplaceEngine?: TextReplaceEngineApi; [key: string]: unknown } = { URL, Node: { TEXT_NODE: 3 }, HTMLElement: FakeElement,
    HTMLInputElement: FakeInput, HTMLTextAreaElement: FakeTextarea };
  const context = createContext(sandbox);
  for (const name of ["match-pattern", "text-replacer"]) {
    runInContext(readFileSync(new URL(`../src/shared/${name}.js`, import.meta.url), "utf8"), context);
  }
  // strict検査済み生成scriptを実行した合成VMだけのAPI接続。
  assert.ok(sandbox.TextReplaceEngine);
  return sandbox.TextReplaceEngine;
}
function plain(value: unknown): unknown { return JSON.parse(JSON.stringify(value)); }

test("連続ルール、literal記号、ASCIIのみの大小文字変換を維持する", () => {
  const api = enginePage();
  assert.equal(api.applyRulesToText("Foo foo FOO İ K", [{findText:"foo",replaceText:"a.b",caseSensitive:false},{findText:"a.b",replaceText:"$&"}]), "$& $& $& İ K");
  assert.equal(api.applyRulesToText("aaaaa", [{findText:"aa",replaceText:"x"}]), "xxa");
  assert.equal(api.applyRulesToText("foo", [null, undefined, {}, {findText:"foo"}]), "");
  assert.equal(api.applyRulesToText(null, []), null);
  assert.equal(api.applyRulesToText(undefined, []), undefined);
});

test("有効状態、空検索、URL全適用とパターン選択を維持する", () => {
  const api = enginePage();
  const all = {enabled:true,findText:"a"};
  const scoped = {enabled:true,findText:"b",matchAllUrls:false,urlPatterns:["https://example.com/*"]};
  const rules = [null, {}, {enabled:false,findText:"a"}, {enabled:true,findText:""}, all, scoped];
  assert.deepEqual(plain(api.getMatchingRulesForUrl(rules,"https://example.com/a")), [all,scoped]);
  assert.deepEqual(plain(api.getMatchingRulesForUrl(rules,"https://another.com/a")), [all]);
  assert.deepEqual(plain(api.getMatchingRulesForUrl(null,"invalid")), []);
});

test("拡大・縮小・末尾と範囲外offsetのselection mapを維持する", () => {
  const api = enginePage();
  const rules = [{findText:"foo",replaceText:"barbar"}];
  assert.deepEqual(plain(api.buildSelectionMaps("fooX",rules)), {text:"barbarX",originalToRenderedOffsets:[0,1,2,6,7],renderedToOriginalOffsets:[0,1,2,3,3,3,3,4]});
  assert.deepEqual(plain(api.transformSelectionRange("fooX",-2,99,rules)), {start:0,end:7});
  assert.deepEqual(plain(api.buildSelectionMaps("aa",[{findText:"a",replaceText:""}])), {text:"",originalToRenderedOffsets:[0,0,0],renderedToOriginalOffsets:[0]});
  assert.equal(api.transformOffset(null,5,[]),0);
  assert.equal(api.transformOffset("fooX",99,rules),7);
  assert.deepEqual(plain(api.createIdentityOffsetMap(3)),[0,1,2,3]);
});

test("入力type、readOnly、disabledとtextareaの対象判定を維持する", () => {
  const api = enginePage();
  for (const type of ["text","search","email","url","tel"]) assert.equal(api.isEligibleField(new FakeInput(type)),true);
  for (const type of ["password","number","checkbox"]) assert.equal(api.isEligibleField(new FakeInput(type)),false);
  const input = new FakeInput(); input.readOnly = true;
  assert.equal(api.isEligibleField(input),false);
  const textarea = new FakeTextarea(); assert.equal(api.isEligibleField(textarea),true);
  textarea.disabled = true; assert.equal(api.isEligibleField(textarea),false);
  assert.equal(api.isEligibleField({}),false);
});

test("editable root、false境界、除外containerとtext node判定を維持する", () => {
  const api = enginePage();
  const root = new FakeElement(); root.attributes.set("contenteditable","true"); root.isContentEditable = true;
  const child = new FakeElement("span"); child.parentElement = root;
  // 合成DOMは既存Node/HTMLElementプロパティだけを実装する。
  const node = Object.assign(new EventTarget(), {nodeType:3,nodeValue:"hello",parentElement:child});
  assert.equal(api.getEditableRoot(node),root);
  assert.equal(api.shouldSkipTextNode(node),false);
  const barrier = new FakeElement(); barrier.attributes.set("contenteditable","false"); barrier.parentElement = root;
  child.parentElement = barrier; assert.equal(api.getEditableRoot(node),null);
  const code = new FakeElement("code"); code.attributes.set("contenteditable","true"); code.isContentEditable = true;
  child.parentElement = code; assert.equal(api.isEligibleEditableRoot(code),false);
  assert.equal(api.shouldSkipTextNode(node),true);
  assert.equal(api.shouldSkipTextNode(null),true);
  assert.equal(api.getEditableRoot(null),null);
});

test("map both selection boundaries through ordered, expanding and contracting literal matches", () => {
  const api = enginePage();
  for (const color of ["Blue", "bLUE"]) {
    const text = color + " edit " + color;
    for (const to of ["B", "", "Silver", "Glossy blue", "$&!"]) {
      const rules = [
        {findText:"blue",replaceText:"Golden",caseSensitive:false},
        {findText:"Golden",replaceText:to},
      ];
      const rendered = api.applyRulesToText(text, rules);
      assert.equal(rendered, to + " edit " + to);
      for (const [old, next] of [[0,0], [5,to.length+1], [9,to.length+5], [text.length,rendered.length]] as const) {
        assert.equal(api.mapBoundary(text,rules,old,false),next);
        assert.equal(api.mapBoundary(text,rules,next,true),old);
      }
    }
  }
});

test("限定ルールは空の一覧では適用せず、複数のうち一つでも一致すれば適用する", () => {
  const api = enginePage();
  const scoped = { enabled: true, findText: "blue", matchAllUrls: false };
  const empty = { ...scoped, urlPatterns: [] };
  const alternatives = { ...scoped, urlPatterns: ["https://example.com/a/*", "https://example.com/b/*"] };
  for (const path of ["a", "b", "c"]) {
    const matches = api.getMatchingRulesForUrl([empty, alternatives], "https://example.com/" + path + "/index");
    assert.deepEqual(plain(matches), path === "c" ? [] : [alternatives]);
  }
});

test("入力欄の無効状態とテキストエリアの読み取り専用状態を個別に除外する", () => {
  const api = enginePage();
  const input = new FakeInput();
  const textarea = new FakeTextarea();
  input.disabled = true;
  textarea.readOnly = true;
  assert.equal(api.isEligibleField(input), false);
  assert.equal(api.isEligibleField(textarea), false);
  input.disabled = false;
  textarea.readOnly = false;
  assert.equal(api.isEligibleField(input), true);
  assert.equal(api.isEligibleField(textarea), true);
});

test("整形済みテキストの子孫と編集不可の要素を除外する", () => {
  const api = enginePage();
  const child = new FakeElement("span");
  const node = Object.assign(new EventTarget(), { nodeType: 3, nodeValue: "blue", parentElement: child });
  child.parentElement = new FakeElement("pre");
  assert.equal(api.shouldSkipTextNode(node), true);
  child.parentElement = new FakeElement("p");
  assert.equal(api.shouldSkipTextNode(node), false);

  const root = new FakeElement();
  root.attributes.set("contenteditable", "true");
  assert.equal(api.isEligibleEditableRoot(root), false);
  root.isContentEditable = true;
  assert.equal(api.isEligibleEditableRoot(root), true);
  // 合成DOMで属性とプロパティを独立させ、属性側の拒否条件も検証する。
  root.attributes.set("contenteditable", "FaLsE");
  assert.equal(api.isEligibleEditableRoot(root), false);
});
