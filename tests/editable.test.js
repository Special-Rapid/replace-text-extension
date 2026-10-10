const assert = require("node:assert/strict");
const fs = require("node:fs");

class FakeElement {
  constructor(tagName = "div") {
    this.tagName = tagName.toUpperCase();
    this.parentElement = null;
    this.attributes = new Map();
    this.isContentEditable = false;
    this.readOnly = false;
    this.disabled = false;
  }

  setAttribute(name, value) {
    this.attributes.set(name, String(value));
    if (name === "contenteditable") {
      this.isContentEditable = String(value).toLowerCase() !== "false";
    }
  }

  getAttribute(name) {
    return this.attributes.has(name) ? this.attributes.get(name) : null;
  }

  closest(selector) {
    const tagNames = selector
      .split(",")
      .map((item) => item.trim().toUpperCase())
      .filter(Boolean);

    let current = this;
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

globalThis.Node = { TEXT_NODE: 3 };
globalThis.HTMLElement = FakeElement;
globalThis.Element = FakeElement;
globalThis.HTMLInputElement = FakeInputElement;
globalThis.HTMLTextAreaElement = FakeTextAreaElement;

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

assert.equal(replaceEngine.isEligibleEditableRoot(editableRoot), true);
assert.equal(replaceEngine.isEligibleEditableRoot(skippedEditable), false);
assert.equal(replaceEngine.getEditableRoot(editableChild), editableRoot);
assert.equal(replaceEngine.getEditableRoot(textNode), editableRoot);
assert.equal(replaceEngine.getEditableRoot(nestedFalseChild), null);
assert.equal(replaceEngine.transformOffset("foo tail", 3, rules), 6);

console.log("editable.test.js passed");
