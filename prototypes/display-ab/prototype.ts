declare var TextReplaceEngine: { applyRulesToText(text: string, rules: { findText: string; replaceText: string; caseSensitive: boolean }[]): string };
(() => {
  const element = (id: string) => {
    const node = document.getElementById(id);
    if (!node) throw new Error(`要素が見つかりません: ${id}`);
    return node;
  };
  const control = <T extends HTMLElement>(id: string, kind: new () => T) => {
    const node = element(id);
    if (!(node instanceof kind)) throw new Error(id);
    return node;
  };
  const original = element("original");
  const shell = element("source-shell");
  const stage = element("stage");
  const preview = element("preview");
  const rendered = element("rendered");
  const edit = control("edit", HTMLButtonElement);
  const find = control("find", HTMLInputElement);
  const replacement = control("replacement", HTMLInputElement);
  const form = control("memo-form", HTMLFormElement);
  const result = control("result", HTMLOutputElement);
  const metrics = element("metrics");
  const note = element("mode-note");
  let mode = "a";
  let editing = false;
  let composing = false;
  let scheduled = false;
  let saved = "";
  let submitted: ReturnType<typeof snapshot> | null = null;
  let originalMutations = 0;
  const durations: number[] = [];
  const originalNodes = [...original.querySelectorAll("*")];
  const snapshot = () => ({
    html: original.innerHTML,
    text: original.textContent,
    values: [...original.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input,textarea")].map(n => n.value),
    form: [...new FormData(form)],
    rich: element("rich").innerHTML,
  });
  const read = () => JSON.stringify(snapshot());
  const save = () => {
    const current = snapshot();
    saved = JSON.stringify(current);
    element("payload").textContent = JSON.stringify({ saved: current, submitted }, null, 2);
  };
  const observer = new MutationObserver(records => {
    originalMutations += records.length;
    save(); schedule();
  });
  observer.observe(original, { childList: true, subtree: true, characterData: true, attributes: true });

  function render() {
    const before = read();
    const started = performance.now();
    const fragment = document.createDocumentFragment();
    const blocks = [...original.querySelectorAll("h2,#paragraphs p,input,textarea,#rich")];
    for (const source of blocks) {
      const value = source instanceof HTMLInputElement || source instanceof HTMLTextAreaElement ? source.value : source.textContent || "";
      const block = document.createElement(source.tagName === "H2" ? "h3" : "p");
      block.style.whiteSpace = "pre-wrap";
      const label = source instanceof HTMLInputElement || source instanceof HTMLTextAreaElement ? source.labels?.[0]?.firstChild?.textContent : source.id === "rich" ? DISPLAY_AB_JA.rich : "";
      if (label) {
        const heading = document.createElement("h3"); heading.textContent = label;
        fragment.append(heading);
      }
      block.textContent = globalThis.TextReplaceEngine.applyRulesToText(value, [{findText: find.value, replaceText: replacement.value, caseSensitive: true}]);
      fragment.append(block);
    }
    rendered.replaceChildren(fragment);
    const elapsed = performance.now() - started;
    durations.push(elapsed);
    if (durations.length > 100) durations.shift();
    if (read() !== before) throw new Error("表示処理が原文を変更しました");
    metrics.textContent = `方式 ${mode.toUpperCase()} / 直近 ${elapsed.toFixed(2)}ms / 保持サンプル ${durations.length} / 原文の変更通知 ${originalMutations}`;
  }
  function schedule() {
    if (scheduled || composing) return;
    scheduled = true;
    requestAnimationFrame(() => { scheduled = false; if (!composing) render(); });
  }
  function updateMode() {
    stage.className = `stage mode-${mode}`;
    preview.hidden = mode === "a" && editing;
    shell.inert = mode === "a" && !editing;
    edit.hidden = mode !== "a";
    edit.textContent = editing ? DISPLAY_AB_JA.preview : DISPLAY_AB_JA.edit;
    note.textContent = mode === "b" ? DISPLAY_AB_JA.modeB : editing ? DISPLAY_AB_JA.editingA : DISPLAY_AB_JA.previewA;
    render();
  }
  document.querySelectorAll<HTMLInputElement>('input[name="mode"]').forEach(radio => radio.addEventListener("change", () => {
    mode = radio.value; updateMode();
  }));
  edit.addEventListener("click", () => {
    editing = !editing; updateMode();
    if (editing) element("memo").focus(); else preview.focus();
  });
  [find, replacement].forEach(input => input.addEventListener("input", schedule));
  original.addEventListener("compositionstart", () => { composing = true; });
  original.addEventListener("compositionend", () => { composing = false; save(); schedule(); });
  original.addEventListener("input", () => { save(); schedule(); });
  form.addEventListener("submit", event => {
    event.preventDefault(); submitted = snapshot(); save(); result.textContent = DISPLAY_AB_JA.sent;
  });
  element("dynamic").addEventListener("click", () => {
    const p = document.createElement("p"); p.textContent = DISPLAY_AB_JA.dynamic;
    element("paragraphs").append(p);
  });
  element("check").addEventListener("click", () => {
    const before = read(); const priorMode = mode; const priorEditing = editing;
    const records = observer.takeRecords(); originalMutations += records.length;
    mode = "a"; editing = false; updateMode(); mode = "b"; updateMode();
    mode = priorMode; editing = priorEditing; updateMode();
    const untouched = read() === before && originalNodes.every(node => original.contains(node)) && observer.takeRecords().length === 0;
    save();
    result.textContent = untouched && saved === before ? DISPLAY_AB_JA.pass : DISPLAY_AB_JA.fail;
  });
  save(); updateMode();
})();
