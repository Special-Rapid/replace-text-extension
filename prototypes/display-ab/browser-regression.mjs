// ego-browser nodejs < prototypes/display-ab/browser-regression.mjs
// この人工fixture専用。実データ・実サイトでは使用しない。
const { default: assert } = await import("node:assert/strict");
const task = await taskSpace("replace-issue19-ab-20261023");
const page = task.page("p1");
await page.goto("http://127.0.0.1:8798/prototypes/display-ab/");
await page.waitForSelector("#rendered p");
const report = await page.evaluate(async () => {
  const source = document.querySelector("#original");
  const memo = document.querySelector("#memo");
  const rich = document.querySelector("#rich");
  const rendered = document.querySelector("#rendered");
  const frame = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const snapshot = () => JSON.stringify({ html: source.innerHTML, text: source.textContent, values: [...source.querySelectorAll("input,textarea")].map(n=>n.value), form: [...new FormData(document.querySelector("#memo-form"))], rich: rich.innerHTML });
  const nodes = []; const walker = document.createTreeWalker(source, NodeFilter.SHOW_ALL);
  while (walker.nextNode()) nodes.push(walker.currentNode);
  const results = [];
  const check = (name, pass) => results.push({ name, pass: !!pass });
  const initial = snapshot();
  for (const mode of ["a", "b", "a", "b"]) {
    document.querySelector(`input[value="${mode}"]`).click(); await frame();
    document.querySelector("#check").click();
    check(`方式${mode} 原文・payload・ノード保持`, snapshot() === initial && nodes.every(node => source.contains(node)) && document.querySelector("#result").textContent.startsWith("PASS"));
  }
  const replacement = document.querySelector("#replacement");
  const long = "長い置換文です。".repeat(500);
  replacement.value = long; replacement.dispatchEvent(new Event("input", {bubbles:true})); await frame();
  check("長文を全文適用", rendered.querySelector("p").textContent === long + "と散歩します。途中で公園に寄り、" + long + "と静かに休みます。");
  check("長文でも原文保持", snapshot() === initial);
  const preview = document.querySelector("#preview");
  check("長文は縦scroll、横overflowなし", preview.scrollHeight > preview.clientHeight && preview.scrollWidth <= preview.clientWidth);
  preview.scrollTop = preview.scrollHeight; check("閲覧欄scroll可能", preview.scrollTop > 0);
  replacement.value = "仲間"; replacement.dispatchEvent(new Event("input",{bubbles:true})); await frame();
  memo.focus(); memo.setSelectionRange(1,1);
  memo.dispatchEvent(new CompositionEvent("compositionstart",{bubbles:true,data:"猫"}));
  const beforeComposition = rendered.textContent;
  memo.value = "入力途中の猫"; memo.dispatchEvent(new InputEvent("input",{bubbles:true,isComposing:true})); await frame();
  check("composition中は表示更新を保留", rendered.textContent === beforeComposition);
  memo.value = "確定した猫"; memo.dispatchEvent(new CompositionEvent("compositionend",{bubbles:true,data:"猫"})); await frame();
  check("確定後に置換表示、入力原文保持", rendered.textContent.includes("確定した仲間") && memo.value === "確定した猫");
  rich.append(document.createTextNode("追加した猫")); await frame();
  check("editable動的更新を反映", rendered.textContent.includes("追加した仲間") && rich.textContent.includes("追加した猫"));
  document.querySelector("#dynamic").click(); await frame();
  check("本文の動的追加を反映", rendered.textContent.includes("動的に追加した仲間の段落です。"));
  const changed = snapshot();
  document.querySelector("#memo-form").requestSubmit();
  const payload = JSON.parse(document.querySelector("#payload").textContent);
  check("模擬保存/送信が原文", JSON.stringify(payload.saved) === changed && JSON.stringify(payload.submitted) === changed);
  const selection = getSelection(); const range = document.createRange();
  // textarea値のcopyではなく本文と閲覧欄のDOM選択契約を検査する。
  range.selectNodeContents(source.querySelector("#paragraphs p")); selection.removeAllRanges(); selection.addRange(range);
  check("元本文の選択は原文", selection.toString().startsWith("猫と"));
  range.selectNodeContents(rendered.querySelector("p")); selection.removeAllRanges(); selection.addRange(range);
  check("閲覧欄の選択は表示文", selection.toString().startsWith("仲間と")); selection.removeAllRanges();
  document.querySelector('input[value="a"]').click(); await frame();
  check("Aは元ページを操作対象から外す", document.querySelector("#source-shell").inert && !preview.hidden);
  document.querySelector("#edit").click();
  check("Aの明示編集で元入力へfocus", !document.querySelector("#source-shell").inert && preview.hidden && document.activeElement === memo);
  document.querySelector("#edit").click();
  check("Aの閲覧復帰で閲覧欄へfocus", document.activeElement === preview && !preview.hidden);
  document.querySelector('input[value="b"]').click(); await frame();
  check("Bは原文編集と閲覧を両方提供", !document.querySelector("#source-shell").inert && !preview.hidden);
  replacement.value = ""; replacement.dispatchEvent(new Event("input",{bubbles:true})); await frame();
  check("空置換を適用、原文保持", rendered.querySelector("p").textContent.startsWith("と散歩") && snapshot() === changed);
  document.querySelector("#find").value = ""; document.querySelector("#find").dispatchEvent(new Event("input",{bubbles:true})); await frame();
  check("空検索は原文表示", rendered.querySelector("p").textContent.startsWith("猫と"));
  return { results, metrics: document.querySelector("#metrics").textContent, sourceCharacters: source.textContent.length, realIME: "未実証（compositionイベントの模擬のみ）", clipboard: "DOM選択検査。OS clipboardは未実証", screenReader: "発声は未実証" };
});
console.log(JSON.stringify(report,null,2));
assert.ok(report.results.every(result=>result.pass),"失敗した回帰項目があります");
console.log("ブラウザー回帰 PASS",report.results.length);
// このspaceは続く描画/keyboard確認で再利用。完了時にfinishする。
