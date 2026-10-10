// CommonJS実行を保ち、型検査時だけ独立moduleとして扱う。
export type {};

const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const fs: typeof import("node:fs") = require("node:fs");

class FakeElement {
  declare tagName: string;
  declare parentElement: FakeElement | null;
  declare attributes: Map<string, string>;
  declare isContentEditable: boolean;
  declare readOnly: boolean;
  declare disabled: boolean;
  constructor(tagName = "div") {
    this.tagName = tagName.toUpperCase();
    this.parentElement = null;
    this.attributes = new Map();
    this.isContentEditable = false;
    this.readOnly = false;
    this.disabled = false;
  }

  setAttribute(name: string, value: unknown) {
    this.attributes.set(name, String(value));
    if (name === "contenteditable") {
      this.isContentEditable = String(value).toLowerCase() !== "false";
    }
  }

  getAttribute(name: string): string | null {
    return this.attributes.has(name) ? this.attributes.get(name)! : null;
  }

  closest(selector: string): FakeElement | null {
    const tagNames = selector
      .split(",")
      .map((item) => item.trim().toUpperCase())
      .filter(Boolean);

    let current: FakeElement | null = this;
    while (current) {
      if (tagNames.includes(current.tagName)) {
        return current;
      }

      current = current.parentElement;
    }

    return null;
  }
}

class FakeInputElement extends FakeElement {
  declare type: string;
  constructor(type = "text") {
    super("input");
    this.type = type;
  }
}

class FakeTextAreaElement extends FakeElement {
  constructor() {
    super("textarea");
  }
}

// 合成DOMのconstructor接続だけに型変換を限定。実ブラウザーDOMの証明ではない。
globalThis.Node = { TEXT_NODE: 3 } as unknown as typeof Node;
globalThis.HTMLElement = FakeElement as unknown as typeof HTMLElement;
globalThis.Element = FakeElement as unknown as typeof Element;
globalThis.HTMLInputElement = FakeInputElement as unknown as typeof HTMLInputElement;
globalThis.HTMLTextAreaElement = FakeTextAreaElement as unknown as typeof HTMLTextAreaElement;

eval(fs.readFileSync("src/shared/text-replacer.js", "utf8"));

const replaceEngine = globalThis.TextReplaceEngine;

const editableRoot = new FakeElement("div");
editableRoot.setAttribute("contenteditable", "true");

const editableChild = new FakeElement("span");
editableChild.parentElement = editableRoot;

const skippedEditable = new FakeElement("code");
skippedEditable.setAttribute("contenteditable", "true");

const nestedFalseRoot = new FakeElement("div");
nestedFalseRoot.setAttribute("contenteditable", "false");
nestedFalseRoot.parentElement = editableRoot;

const nestedFalseChild = new FakeElement("span");
nestedFalseChild.parentElement = nestedFalseRoot;

const textNode = {
  nodeType: 3,
  nodeValue: "editable text",
  parentElement: editableChild,
};

const rules = [
  {
    enabled: true,
    findText: "foo",
    replaceText: "barbar",
    urlPatterns: ["https://example.com/*"],
  },
];

assert.equal(replaceEngine.isEligibleEditableRoot(editableRoot as unknown as EventTarget), true);
assert.equal(replaceEngine.isEligibleEditableRoot(skippedEditable as unknown as EventTarget), false);
assert.equal(replaceEngine.getEditableRoot(editableChild as unknown as EventTarget), editableRoot);
assert.equal(replaceEngine.getEditableRoot(textNode as unknown as EventTarget), editableRoot);
assert.equal(replaceEngine.getEditableRoot(nestedFalseChild as unknown as EventTarget), null);
assert.equal(replaceEngine.transformOffset("foo tail", 3, rules), 6);

console.log("editable.test.cts passed");
