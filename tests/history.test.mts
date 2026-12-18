import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createContext, runInContext } from "node:vm";

const script = readFileSync(
  new URL("../src/content-script.js", import.meta.url),
  "utf8",
);

async function harness() {
  const location = { href: "https://example.invalid/out" };
  const routes: string[] = [];
  const calls: { method: string; receiver: unknown; args: unknown[] }[] = [];
  const rejection = new Error("History rejected");
  const result = { ok: true };
  function original(method: string) {
    return function (this: unknown, ...args: unknown[]) {
      calls.push({ method, receiver: this, args });
      if (args[0] === rejection) throw rejection;
      if (args[2] != null)
        location.href = new URL(String(args[2]), location.href).href;
      return result;
    };
  }
  const history = {
    pushState: original("pushState"),
    replaceState: original("replaceState"),
  };
  let poll: () => void = () => {
    throw new Error("No fallback timer");
  };
  const document = {
    hidden: false,
    documentElement: {},
    addEventListener() {},
  };
  const empty = () => ({ rules: [] });
  const context = createContext({
    history,
    location,
    document,
    TextReplaceShared: { createDefaultSettings: empty, loadSettings: empty },
    TextReplaceEngine: {
      getMatchingRulesForUrl(_rules: unknown, url: string) {
        routes.push(url);
        return [];
      },
    },
    chrome: { storage: { onChanged: { addListener() {} } } },
    MutationObserver: class {
      observe() {}
    },
    addEventListener() {},
    setTimeout() {
      return 1;
    },
    setInterval(callback: () => void) {
      poll = callback;
      return 2;
    },
  });
  runInContext(script, context);
  await new Promise<void>((resolve) => setImmediate(resolve));
  return {
    location,
    history,
    document,
    routes,
    result,
    calls,
    rejection,
    tick: () => poll(),
  };
}

for (const method of ["pushState", "replaceState"] as const) {
  test(
    method +
      " forwards the receiver, arguments, return value and exception unchanged",
    async () => {
      const env = await harness();
      const receiver = { navigation: "test" };
      const state = { id: 42 };
      const url = new URL("/in", env.location.href);
      for (const args of [
        [state, ""],
        [state, "", undefined],
        [state, "", null],
        [state, "", url],
        [state, "", "/next"],
      ]) {
        assert.equal(env.history[method].apply(receiver, args), env.result);
        const last = env.calls.at(-1);
        assert.ok(last);
        assert.equal(last.method, method);
        assert.equal(last.receiver, receiver);
        assert.equal(last.args.length, args.length);
        args.forEach((v, i) => assert.equal(last.args[i], v));
        assert.equal(env.routes.at(-1), env.location.href);
      }
      const before = env.routes.slice();
      env.location.href = "https://example.invalid/not-committed";
      assert.throws(
        () =>
          env.history[method].call(receiver, env.rejection, "", "/rejected"),
        (e) => e === env.rejection,
      );
      assert.deepEqual(env.routes, before);
      assert.equal(env.calls.length, 6);
    },
  );
}

test("URL fallback checks inactive rules on the next visible tick without rescanning a stationary URL", async () => {
  const env = await harness();
  assert.deepEqual(env.routes, [env.location.href]);
  env.document.hidden = true;
  env.location.href = "https://example.invalid/in";
  env.tick();
  assert.equal(env.routes.length, 1);
  env.document.hidden = false;
  env.tick();
  env.tick();
  assert.equal(env.routes.length, 2);
  assert.equal(env.routes.at(-1), env.location.href);
});

test("a page-only route change without Navigation API is observed before the next edit", async () => {
  const location = { href: "https://example.invalid/in/one" };
  const rules = [
    {
      enabled: true,
      findText: "Blue",
      replaceText: "Silver",
      matchAllUrls: false,
      urlPatterns: ["https://example.invalid/in/*"],
    },
  ];
  class Field {
    matches() { return false; }
    type = "text";
    value = "Blue field";
    selectionStart = this.value.length;
    selectionEnd = this.value.length;
    selectionDirection = "none";
    setSelectionRange(a: number, b: number, dir: string) {
      this.selectionStart = a;
      this.selectionEnd = b;
      this.selectionDirection = dir;
    }
  }
  const field = new Field();
  const events = new Map<
    string,
    (event: { target: Field; data: string }) => void
  >();
  const context = createContext({
    URL,
    location,
    HTMLElement: Field,
    HTMLInputElement: Field,
    HTMLTextAreaElement: class {},
    document: {
      documentElement: {},
      activeElement: field,
      addEventListener(
        name: string,
        fn: (event: { target: Field; data: string }) => void,
      ) {
        events.set(name, fn);
      },
    },
    TextReplaceShared: {
      createDefaultSettings: () => ({ rules: [] }),
      loadSettings: () => ({ rules }),
    },
    chrome: { storage: { onChanged: { addListener() {} } } },
    history: { pushState() {}, replaceState() {} },
    addEventListener() {},
    MutationObserver: class {
      observe() {}
    },
    setTimeout() {
      return 1;
    },
    setInterval() {
      return 2;
    },
  });
  for (const module of ["match-pattern", "text-replacer"]) {
    runInContext(
      readFileSync(
        new URL("../src/shared/" + module + ".js", import.meta.url),
        "utf8",
      ),
      context,
    );
  }
  runInContext(script, context);
  await new Promise<void>((resolve) => setImmediate(resolve));
  const input = events.get("input");
  assert.ok(input);
  input({ target: field, data: field.value });
  assert.equal(field.value, "Silver field");
  location.href = "https://example.invalid/out/other";
  field.value += "!";
  field.setSelectionRange(field.value.length, field.value.length, "none");
  input({ target: field, data: "!" });
  assert.deepEqual(
    [field.value, field.selectionStart, field.selectionEnd],
    ["Blue field!", 11, 11],
  );
});
