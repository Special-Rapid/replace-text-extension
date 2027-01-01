const assert: typeof import("node:assert/strict") = process.getBuiltinModule("node:assert/strict");
const fs = process.getBuiltinModule("node:fs");

globalThis.URL = URL;

eval(fs.readFileSync("src/shared/match-pattern.js", "utf8"));
eval(fs.readFileSync("src/shared/settings.js", "utf8"));
eval(fs.readFileSync("src/shared/text-replacer.js", "utf8"));

const matchPattern = globalThis.TextReplaceMatchPattern;
const shared = globalThis.TextReplaceShared;
const replaceEngine = globalThis.TextReplaceEngine;

assert.equal(matchPattern.isValidMatchPattern("https://example.com/*"), true);
assert.equal(matchPattern.isValidMatchPattern("http://localhost/*"), true);
assert.equal(matchPattern.isValidMatchPattern("http://*:*/*"), true);
assert.equal(matchPattern.isValidMatchPattern("http://localhost:3000/*"), false);
assert.equal(
  matchPattern.isValidMatchPattern("https://*.example.com/foo*bar"),
  true
);

assert.equal(
  matchPattern.matchesPattern(
    "https://example.com/*",
    "https://example.com/path?q=1#hash"
  ),
  true
);
assert.equal(
  matchPattern.matchesPattern("http://localhost/*", "http://localhost:5173/demo"),
  true
);
assert.equal(
  matchPattern.matchesPattern("http://*:*/*", "http://127.0.0.1:3000/demo"),
  true
);
assert.equal(
  matchPattern.matchesPattern(
    "https://*.example.com/foo*bar",
    "https://docs.example.com/foo/baz/bar"
  ),
  true
);
assert.equal(
  matchPattern.matchesPattern("https://example.com/*", "https://another.com/path"),
  false
);

const rules = [
  {
    enabled: true,
    matchAllUrls: false,
    findText: "foo",
    replaceText: "bar",
    urlPatterns: ["https://example.com/*"],
    caseSensitive: true,
  },
];

assert.equal(replaceEngine.applyRulesToText("foo test foo", rules), "bar test bar");
assert.equal(replaceEngine.getMatchingRulesForUrl(rules, "https://example.com/x").length, 1);
assert.equal(replaceEngine.getMatchingRulesForUrl(rules, "https://another.com/x").length, 0);
assert.equal(
  replaceEngine.getMatchingRulesForUrl(
    [
      {
        enabled: true,
        matchAllUrls: true,
        findText: "foo",
        replaceText: "bar",
        urlPatterns: [],
      },
    ],
    "https://another.com/x"
  ).length,
  1
);
assert.equal(replaceEngine.transformOffset("hello foo world", 9, rules), 9);

const expandedRange = replaceEngine.transformSelectionRange(
  "fooX",
  4,
  4,
  [
    {
      enabled: true,
      findText: "foo",
      replaceText: "barbar",
      urlPatterns: ["https://example.com/*"],
    },
  ]
);
assert.deepEqual(expandedRange, { start: 7, end: 7 });

const reapplyMaps = replaceEngine.buildSelectionMaps("fooX", [
  {
    enabled: true,
    findText: "foo",
    replaceText: "barbar",
    urlPatterns: ["https://example.com/*"],
  },
]);
assert.equal(reapplyMaps.text, "barbarX");
assert.equal(reapplyMaps.renderedToOriginalOffsets[7], 4);

assert.equal(
  replaceEngine.applyRulesToText("Foo foo FOO", [
    {
      enabled: true,
      findText: "foo",
      replaceText: "bar",
      urlPatterns: ["https://example.com/*"],
      caseSensitive: true,
    },
  ]),
  "Foo bar FOO"
);

assert.equal(
  replaceEngine.applyRulesToText("Foo foo FOO", [
    {
      enabled: true,
      findText: "foo",
      replaceText: "bar",
      urlPatterns: ["https://example.com/*"],
      caseSensitive: false,
    },
  ]),
  "bar bar bar"
);

assert.equal(
  replaceEngine.applyRulesToText("a.b axb a.b", [
    {
      enabled: true,
      findText: "a.b",
      replaceText: "dot",
      urlPatterns: ["https://example.com/*"],
      caseSensitive: false,
    },
  ]),
  "dot axb dot"
);

assert.equal(
  replaceEngine.applyRulesToText("* * +", [
    {
      enabled: true,
      findText: "*",
      replaceText: "star",
      urlPatterns: ["https://example.com/*"],
      caseSensitive: false,
    },
  ]),
  "star star +"
);

assert.equal(
  replaceEngine.transformOffset("Foo tail", 3, [
    {
      enabled: true,
      findText: "foo",
      replaceText: "barbar",
      urlPatterns: ["https://example.com/*"],
      caseSensitive: false,
    },
  ]),
  6
);

const normalizedLegacyRule = shared.normalizeRule({
  id: "legacy",
  enabled: true,
  label: "legacy",
  urlPatterns: ["https://example.com/*"],
  findText: "Foo",
  replaceText: "bar",
});
assert.ok(normalizedLegacyRule);
assert.equal(normalizedLegacyRule.caseSensitive, true);
assert.equal(normalizedLegacyRule.matchAllUrls, true);

const emptyRule = shared.createEmptyRule();
assert.equal(emptyRule.caseSensitive, false);
assert.equal(emptyRule.matchAllUrls, true);
assert.deepEqual(emptyRule.urlPatterns, []);

console.log("shared.test.cts passed");
