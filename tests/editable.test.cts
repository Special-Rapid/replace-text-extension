// CommonJS実行を保ち、型検査時だけ独立moduleとして扱う。
export type {};

const assert: typeof import("node:assert/strict") = process.getBuiltinModule("node:assert/strict");
const fs = process.getBuiltinModule("node:fs");

const vm = process.getBuiltinModule("node:vm");

class FakeElement extends EventTarget {
  matches(selector: string) { return selector === ":disabled" && this.disabled; }
  declare tagName: string;
  declare parentElement: FakeElement | null;
  declare attributes: Map<string, string>;
  declare isContentEditable: boolean;
  declare readOnly: boolean;
  declare disabled: boolean;
  constructor(tagName = "div") {
    super();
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
    return this.attributes.get(name) ?? null;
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

// Limit the DOM substitutes to the generated script’s own realm.
const sandbox: { TextReplaceEngine?: TextReplaceEngineApi; [key: string]: unknown } = {
  Node: { TEXT_NODE: 3 },
  HTMLElement: FakeElement,
  Element: FakeElement,
  HTMLInputElement: FakeInputElement,
  HTMLTextAreaElement: FakeTextAreaElement,
};
vm.runInNewContext(fs.readFileSync("src/shared/text-replacer.js", "utf8"), sandbox);
const replaceEngine = sandbox.TextReplaceEngine;
assert.ok(replaceEngine);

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

const textNode = Object.assign(new EventTarget(), {
  nodeType: 3,
  nodeValue: "editable text",
  parentElement: editableChild,
});

const rules = [
  {
    enabled: true,
    findText: "foo",
    replaceText: "barbar",
    urlPatterns: ["https://example.com/*"],
  },
];

assert.equal(replaceEngine.isEligibleEditableRoot(editableRoot), true);
assert.equal(replaceEngine.isEligibleEditableRoot(skippedEditable), false);
assert.equal(replaceEngine.getEditableRoot(editableChild), editableRoot);
assert.equal(replaceEngine.getEditableRoot(textNode), editableRoot);
assert.equal(replaceEngine.getEditableRoot(nestedFalseChild), null);
assert.equal(replaceEngine.transformOffset("foo tail", 3, rules), 6);

console.log("editable.test.cts passed");
