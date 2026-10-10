import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = dirname(fileURLToPath(import.meta.url));
const arguments_ = process.argv.slice(2);
if (arguments_.length > 1 || (arguments_.length === 1 && arguments_[0] !== "--check")) {
  throw new Error("引数は --check のみ指定できます。");
}
const check = arguments_[0] === "--check";
const configPath = join(root, "tsconfig.content.json");
const format = (diagnostics: readonly ts.Diagnostic[]): string =>
  ts.formatDiagnosticsWithColorAndContext(diagnostics, {
    getCurrentDirectory: () => root,
    getCanonicalFileName: (name) => name,
    getNewLine: () => "\n",
  });
const config = ts.readConfigFile(configPath, ts.sys.readFile);
if (config.error) throw new Error(format([config.error]));
const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, root);
if (parsed.errors.length) throw new Error(format(parsed.errors));
const sources = ["src/shared/match-pattern.ts", "src/shared/settings.ts", "src/shared/text-replacer.ts", "src/content-script.ts"].map((name) => join(root, name));
if (parsed.fileNames.length !== sources.length || parsed.fileNames.some((name, index) => name !== sources[index])) {
  throw new Error("この段階の型検査対象は共有3件とcontent-script.tsだけです。");
}
const temporary = await mkdtemp(join(tmpdir(), "text-replace-typescript-"));
try {
  const program = ts.createProgram(parsed.fileNames, {
    ...parsed.options,
    noEmit: false,
    noEmitOnError: true,
    outDir: temporary,
  });
  const diagnostics = ts.getPreEmitDiagnostics(program);
  if (diagnostics.some((item) => item.category === ts.DiagnosticCategory.Error)) {
    throw new Error(format(diagnostics));
  }
  const result = program.emit();
  if (result.emitSkipped || result.diagnostics.some((item) => item.category === ts.DiagnosticCategory.Error)) {
    throw new Error(format(result.diagnostics));
  }
  // 全出力の読取りが成功してから比較・更新する。
  const outputs = await Promise.all(["src/content-script"].map(async (name) => ({
    name,
    generated: await readFile(join(temporary, `${name}.js`)),
    destination: join(root, `${name}.js`),
  })));
  for (const output of outputs) {
    if (check) {
      if (!output.generated.equals(await readFile(output.destination))) {
        throw new Error(`${output.name}.jsがTypeScript正本と一致しません。npm run build:content で再生成してください。`);
      }
    } else {
      await writeFile(output.destination, output.generated);
    }
  }
  console.log(check ? "src/content-script.jsの一致確認PASS" : "src/content-script.jsを生成しました");
} finally {
  await rm(temporary, { recursive: true, force: true });
}
