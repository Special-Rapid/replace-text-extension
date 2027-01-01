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
    function hasFields(input) {
        return input !== null && typeof input === "object";
    }
    function isList(input) {
        return Array.isArray(input);
    }
    function normalizeSettings(input) {
        if (!hasFields(input) || !isList(input['rules'])) {
            return createDefaultSettings();
        }
        return {
            version: SETTINGS_VERSION,
            rules: input['rules'].map(normalizeRule).filter((rule) => rule !== null),
        };
    }
    function normalizeRule(input) {
        if (!hasFields(input))
            return null;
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
