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

  function hasFields(input: unknown): input is Record<string, unknown> {
    return input !== null && typeof input === "object";
  }

  function isList(input: unknown): input is unknown[] {
    return Array.isArray(input);
  }

  function normalizeSettings(input: unknown): TextReplaceSettings {
    if (!hasFields(input) || !isList(input['rules'])) {
      return createDefaultSettings();
    }
    return {
      version: SETTINGS_VERSION,
      rules: input['rules'].map(normalizeRule).filter((rule) => rule !== null),
    };
  }

  function normalizeRule(input: unknown): TextReplaceRule | null {
    if (!hasFields(input)) return null;
    const { id, enabled, label, matchAllUrls, urlPatterns, findText, replaceText, caseSensitive } = input;
    return {
      id: typeof id === "string" && id ? id : createRuleId(),
      enabled: Boolean(enabled),
      label: typeof label === "string" ? label : "",
      matchAllUrls: typeof matchAllUrls === "boolean" ? matchAllUrls : true,
      urlPatterns: isList(urlPatterns)
        ? urlPatterns.map((value) => String(value).trim()).filter(Boolean)
        : [],
      findText: typeof findText === "string" ? findText : "",
      replaceText: typeof replaceText === "string" ? replaceText : "",
      caseSensitive: typeof caseSensitive === "boolean" ? caseSensitive : true,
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
