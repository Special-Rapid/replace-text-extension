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
const configPath = join(root, "tsconfig.shared.json");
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
if (parsed.fileNames.length !== 1 || parsed.fileNames[0] !== join(root, "src/shared/match-pattern.ts")) {
  throw new Error("この段階の生成対象は match-pattern.ts だけです。");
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
  const generated = await readFile(join(temporary, "match-pattern.js"));
  const destination = join(root, "src/shared/match-pattern.js");
  if (check) {
    if (!generated.equals(await readFile(destination))) {
      throw new Error("生成JSがTypeScript正本と一致しません。npm run build:shared で再生成してください。");
    }
  } else {
    await writeFile(destination, generated);
  }
  console.log(check ? "生成JSの一致確認PASS" : "match-pattern.jsを生成しました");
} finally {
  await rm(temporary, { recursive: true, force: true });
}
