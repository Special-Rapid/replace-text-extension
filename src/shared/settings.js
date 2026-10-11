(function () {
    const STORAGE_KEY = "settings";
    const SETTINGS_VERSION = 1;
    const DEFAULT_URL_PATTERN = "https://example.com/*";
    function createDefaultSettings() {
        return {
            version: SETTINGS_VERSION,
            rules: [],
        };
    }
    function createEmptyRule() {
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
    async function loadSettings() {
        const stored = await chrome.storage.local.get(STORAGE_KEY);
        return normalizeSettings(stored[STORAGE_KEY]);
    }
    async function saveSettings(settings) {
        const normalized = normalizeSettings(settings);
        await chrome.storage.local.set({
            [STORAGE_KEY]: normalized,
        });
        return normalized;
    }
    function normalizeSettings(input) {
        const fallback = createDefaultSettings();
        if (!input || typeof input !== "object") {
            return fallback;
        }
        // mapの戻り値はrule/nullだけ。既存filter(Boolean)がnullを除く。
        const rules = Array.isArray(input.rules)
            ? input.rules.map(normalizeRule).filter(Boolean)
            : [];
        return {
            version: SETTINGS_VERSION,
            rules,
        };
    }
    function normalizeRule(input) {
        if (!input || typeof input !== "object") {
            return null;
        }
        const urlPatterns = Array.isArray(input.urlPatterns)
            ? input.urlPatterns
                .map((value) => String(value).trim())
                .filter(Boolean)
            : [];
        return {
            id: typeof input.id === "string" && input.id ? input.id : createRuleId(),
            enabled: Boolean(input.enabled),
            label: typeof input.label === "string" ? input.label : "",
            matchAllUrls: typeof input.matchAllUrls === "boolean" ? input.matchAllUrls : true,
            urlPatterns,
            findText: typeof input.findText === "string" ? input.findText : "",
            replaceText: typeof input.replaceText === "string" ? input.replaceText : "",
            caseSensitive: typeof input.caseSensitive === "boolean" ? input.caseSensitive : true,
        };
    }
    function createRuleId() {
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
