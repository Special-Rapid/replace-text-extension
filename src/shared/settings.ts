type TextReplaceRule = {
  id: string;
  enabled: boolean;
  label: string;
  matchAllUrls: boolean;
  urlPatterns: string[];
  findText: string;
  replaceText: string;
  caseSensitive: boolean;
};
type TextReplaceSettings = { version: 1; rules: TextReplaceRule[] };
// optionsの既存保存payloadはIDを省略し、保存後normalizeで補う。
type TextReplaceSavedSettings = { version: 1; rules: Omit<TextReplaceRule, "id">[] };
// 既存object確認後のプロパティ読取りだけを表す。値はunknownのまま検査する。
type SettingsInputObject = { rules?: unknown };
type RuleInputObject = {
  id?: unknown;
  enabled?: unknown;
  label?: unknown;
  matchAllUrls?: unknown;
  urlPatterns?: unknown;
  findText?: unknown;
  replaceText?: unknown;
  caseSensitive?: unknown;
};
// この共有処理が使用するChrome APIだけを記述する。
declare var chrome: {
  storage: { local: {
    get(key: "settings"): Promise<{ settings?: unknown }>;
    set(values: { settings: TextReplaceSettings | TextReplaceSavedSettings }): Promise<void>;
  }; onChanged: {
    addListener(callback: (changes: Record<string, { oldValue?: unknown; newValue?: unknown }>, areaName: string) => void): void;
  } };
};
type TextReplaceSharedApi = {
  STORAGE_KEY: "settings";
  SETTINGS_VERSION: 1;
  DEFAULT_URL_PATTERN: "https://example.com/*";
  createDefaultSettings(): TextReplaceSettings;
  createEmptyRule(): TextReplaceRule;
  loadSettings(): Promise<TextReplaceSettings>;
  normalizeSettings(input: unknown): TextReplaceSettings;
  normalizeRule(input: unknown): TextReplaceRule | null;
  saveSettings(settings: unknown): Promise<TextReplaceSettings>;
};
declare var TextReplaceShared: TextReplaceSharedApi;
(function () {
  const STORAGE_KEY = "settings";
  const SETTINGS_VERSION = 1;
  const DEFAULT_URL_PATTERN = "https://example.com/*";

  function createDefaultSettings(): TextReplaceSettings {
    return {
      version: SETTINGS_VERSION,
      rules: [],
    };
  }

  function createEmptyRule(): TextReplaceRule {
    return {
      id: createRuleId(),
      enabled: true,
      label: "",
      matchAllUrls: true,
      urlPatterns: [],
      findText: "",
      replaceText: "",
      caseSensitive: false,
    };
  }

  async function loadSettings(): Promise<TextReplaceSettings> {
    const stored = await chrome.storage.local.get(STORAGE_KEY);
    return normalizeSettings(stored[STORAGE_KEY]);
  }

  async function saveSettings(settings: unknown): Promise<TextReplaceSettings> {
    const normalized = normalizeSettings(settings);
    await chrome.storage.local.set({
      [STORAGE_KEY]: normalized,
    });
    return normalized;
  }

  function normalizeSettings(input: unknown): TextReplaceSettings {
    const fallback = createDefaultSettings();
    if (!input || typeof input !== "object") {
      return fallback;
    }

    // mapの戻り値はrule/nullだけ。既存filter(Boolean)がnullを除く。
    const rules = Array.isArray((input as SettingsInputObject).rules)
      ? ((input as SettingsInputObject).rules as unknown[]).map(normalizeRule).filter(Boolean) as TextReplaceRule[]
      : [];

    return {
      version: SETTINGS_VERSION,
      rules,
    };
  }

  function normalizeRule(input: unknown): TextReplaceRule | null {
    if (!input || typeof input !== "object") {
      return null;
    }

    const urlPatterns = Array.isArray((input as RuleInputObject).urlPatterns)
      ? ((input as RuleInputObject).urlPatterns as unknown[])
          .map((value) => String(value).trim())
          .filter(Boolean)
      : [];

    return {
      id: typeof (input as RuleInputObject).id === "string" && (input as RuleInputObject).id ? ((input as RuleInputObject).id as string) : createRuleId(),
      enabled: Boolean((input as RuleInputObject).enabled),
      label: typeof (input as RuleInputObject).label === "string" ? ((input as RuleInputObject).label as string) : "",
      matchAllUrls:
        typeof (input as RuleInputObject).matchAllUrls === "boolean" ? ((input as RuleInputObject).matchAllUrls as boolean) : true,
      urlPatterns,
      findText: typeof (input as RuleInputObject).findText === "string" ? ((input as RuleInputObject).findText as string) : "",
      replaceText:
        typeof (input as RuleInputObject).replaceText === "string" ? ((input as RuleInputObject).replaceText as string) : "",
      caseSensitive:
        typeof (input as RuleInputObject).caseSensitive === "boolean" ? ((input as RuleInputObject).caseSensitive as boolean) : true,
    };
  }

  function createRuleId(): string {
    if (globalThis.crypto && typeof globalThis.crypto.randomUUID === "function") {
      return globalThis.crypto.randomUUID();
    }

    return `rule-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }

  globalThis.TextReplaceShared = {
    STORAGE_KEY,
    SETTINGS_VERSION,
    DEFAULT_URL_PATTERN,
    createDefaultSettings,
    createEmptyRule,
    loadSettings,
    normalizeSettings,
    normalizeRule,
    saveSettings,
  };
})();
