(function () {
    const shared = globalThis.TextReplaceShared;
    const matchPattern = globalThis.TextReplaceMatchPattern;
    if (!shared || !matchPattern) {
        return;
    }
    function required(node, kind, name) {
        if (!(node instanceof kind))
            throw new Error("Invalid options element (" + name + ")");
        return node;
    }
    function byId(id, kind) {
        return required(document.getElementById(id), kind, id);
    }
    const elements = {
        addRuleButton: byId("add-rule-button", HTMLButtonElement),
        saveButton: byId("save-button", HTMLButtonElement),
        statusMessage: byId("status-message", HTMLElement),
        errorMessage: byId("error-message", HTMLElement),
        rulesList: byId("rules-list", HTMLElement),
        ruleTemplate: byId("rule-template", HTMLTemplateElement),
    };
    const STATUS_DISMISS_DELAY_MS = 3000;
    const state = {
        settings: shared.createDefaultSettings(),
        settingsLoaded: false,
        saving: false,
        validationErrors: new Map(),
        statusTimerId: null,
    };
    document.addEventListener("DOMContentLoaded", init);
    async function init() {
        setSettingsLoaded(false);
        bindToolbar();
        setPendingStatus("設定を読み込んでいます…");
        try {
            state.settings = await shared.loadSettings();
            render();
            clearMessages();
            setSettingsLoaded(true);
        }
        catch (_error) {
            state.settings = shared.createDefaultSettings();
            elements.rulesList.replaceChildren();
            setError("設定の読み込みに失敗しました。画面を再読み込みしてください。");
        }
    }
    function setSettingsLoaded(loaded) {
        state.settingsLoaded = loaded;
        syncToolbar();
    }
    function canEdit() {
        return state.settingsLoaded && !state.saving;
    }
    function syncToolbar() {
        elements.addRuleButton.disabled = !canEdit();
        elements.saveButton.disabled = !canEdit();
    }
    function bindToolbar() {
        elements.addRuleButton.addEventListener("click", () => {
            if (!canEdit())
                return;
            clearMessages();
            state.validationErrors.clear();
            state.settings.rules.push(shared.createEmptyRule());
            render();
            focusLastRuleLabel();
            setStatus("新しいルールを追加しました。");
        });
        elements.saveButton.addEventListener("click", async () => {
            if (!canEdit())
                return;
            clearMessages();
            const validation = validateSettings(state.settings);
            state.validationErrors = validation.byRule;
            render();
            if (!validation.valid) {
                setError(validation.summary);
                return;
            }
            const payload = serializeSettings(state.settings);
            const restoreSaveFocus = document.activeElement === elements.saveButton;
            state.saving = true;
            syncToolbar();
            try {
                render();
                setPendingStatus("保存しています…");
                await chrome.storage.local.set({
                    [shared.STORAGE_KEY]: payload,
                });
                state.settings = shared.normalizeSettings(payload);
                state.validationErrors.clear();
                setStatus("ルールを保存しました。");
            }
            catch (_error) {
                setError("設定の保存に失敗しました。");
            }
            finally {
                state.saving = false;
                render();
                syncToolbar();
                if (restoreSaveFocus &&
                    (document.activeElement === document.body || document.activeElement === elements.saveButton)) {
                    elements.saveButton.focus();
                }
            }
        });
    }
    function render() {
        elements.rulesList.innerHTML = "";
        if (state.settings.rules.length === 0) {
            const emptyState = document.createElement("div");
            emptyState.className = "empty-state";
            emptyState.textContent = "まだルールがありません。「ルールを追加」から始めてください。";
            elements.rulesList.append(emptyState);
            return;
        }
        state.settings.rules.forEach((rule, index) => {
            const fragment = required(elements.ruleTemplate.content.cloneNode(true), DocumentFragment, "rule-template");
            function field(selector, kind) {
                return required(fragment.querySelector(selector), kind, selector);
            }
            const card = field(".rule-card", HTMLElement);
            const enabledInput = field('[data-field="enabled"]', HTMLInputElement);
            const labelInput = field('[data-field="label"]', HTMLInputElement);
            const matchAllUrlsInput = field('[data-field="matchAllUrls"]', HTMLInputElement);
            const urlPatternsInput = field('[data-field="urlPatterns"]', HTMLTextAreaElement);
            const urlPatternsField = urlPatternsInput.closest(".field");
            const urlPatternsHint = fragment.querySelector('[data-role="url-pattern-hint"]');
            const findTextInput = field('[data-field="findText"]', HTMLInputElement);
            const replaceTextInput = field('[data-field="replaceText"]', HTMLInputElement);
            const caseSensitiveInput = field('[data-field="caseSensitive"]', HTMLInputElement);
            const moveUpButton = field('[data-action="move-up"]', HTMLButtonElement);
            const moveDownButton = field('[data-action="move-down"]', HTMLButtonElement);
            const removeButton = field('[data-action="remove"]', HTMLButtonElement);
            const errorList = field(".rule-errors", HTMLElement);
            enabledInput.checked = rule.enabled;
            labelInput.value = rule.label;
            matchAllUrlsInput.checked = rule.matchAllUrls !== false;
            urlPatternsInput.value = rule.urlPatterns.join("\n");
            findTextInput.value = rule.findText;
            replaceTextInput.value = rule.replaceText;
            caseSensitiveInput.checked = Boolean(rule.caseSensitive);
            syncUrlPatternsField(rule.matchAllUrls !== false, urlPatternsInput, urlPatternsField, urlPatternsHint);
            moveUpButton.disabled = index === 0;
            moveDownButton.disabled = index === state.settings.rules.length - 1;
            enabledInput.addEventListener("change", () => {
                if (!canEdit())
                    return;
                updateRule(rule.id, { enabled: enabledInput.checked });
                clearRuleError(rule.id, card, errorList);
            });
            labelInput.addEventListener("input", () => {
                if (!canEdit())
                    return;
                updateRule(rule.id, { label: labelInput.value });
                clearRuleError(rule.id, card, errorList);
            });
            matchAllUrlsInput.addEventListener("change", () => {
                if (!canEdit())
                    return;
                const currentRule = state.settings.rules.find((current) => current.id === rule.id);
                if (!currentRule)
                    return;
                const patch = {
                    matchAllUrls: matchAllUrlsInput.checked,
                };
                if (!matchAllUrlsInput.checked && currentRule.urlPatterns.length === 0) {
                    patch.urlPatterns = [shared.DEFAULT_URL_PATTERN];
                }
                elements.errorMessage.textContent = "";
                updateRule(rule.id, patch);
                urlPatternsInput.value = (patch.urlPatterns || currentRule.urlPatterns).join("\n");
                syncUrlPatternsField(matchAllUrlsInput.checked, urlPatternsInput, urlPatternsField, urlPatternsHint);
                clearRuleError(rule.id, card, errorList);
            });
            urlPatternsInput.addEventListener("input", () => {
                if (!canEdit())
                    return;
                updateRule(rule.id, {
                    urlPatterns: splitLines(urlPatternsInput.value),
                });
                clearRuleError(rule.id, card, errorList);
            });
            findTextInput.addEventListener("input", () => {
                if (!canEdit())
                    return;
                updateRule(rule.id, { findText: findTextInput.value });
                clearRuleError(rule.id, card, errorList);
            });
            replaceTextInput.addEventListener("input", () => {
                if (!canEdit())
                    return;
                updateRule(rule.id, { replaceText: replaceTextInput.value });
                clearRuleError(rule.id, card, errorList);
            });
            caseSensitiveInput.addEventListener("change", () => {
                if (!canEdit())
                    return;
                updateRule(rule.id, { caseSensitive: caseSensitiveInput.checked });
                clearRuleError(rule.id, card, errorList);
            });
            removeButton.addEventListener("click", () => {
                if (!canEdit())
                    return;
                clearMessages();
                state.validationErrors.delete(rule.id);
                state.settings.rules = state.settings.rules.filter((currentRule) => currentRule.id !== rule.id);
                render();
                focusRuleLabel(Math.min(index, state.settings.rules.length - 1));
                setStatus("ルールを削除しました。");
            });
            moveUpButton.addEventListener("click", () => {
                moveRule(index, index - 1);
            });
            moveDownButton.addEventListener("click", () => {
                moveRule(index, index + 1);
            });
            if (state.saving) {
                [enabledInput, labelInput, matchAllUrlsInput, urlPatternsInput,
                    findTextInput, replaceTextInput, caseSensitiveInput,
                    moveUpButton, moveDownButton, removeButton].forEach((control) => {
                    control.disabled = true;
                });
            }
            const messages = state.validationErrors.get(rule.id) || [];
            if (messages.length > 0) {
                card.classList.add("has-error");
                errorList.hidden = false;
                errorList.replaceChildren(...messages.map((message) => {
                    const item = document.createElement("li");
                    item.textContent = message;
                    return item;
                }));
            }
            card.dataset['ruleId'] = rule.id;
            elements.rulesList.append(fragment);
        });
    }
    function updateRule(ruleId, patch) {
        state.settings.rules = state.settings.rules.map((rule) => rule.id === ruleId ? { ...rule, ...patch } : rule);
    }
    function moveRule(fromIndex, toIndex) {
        if (!canEdit())
            return;
        if (toIndex < 0 || toIndex >= state.settings.rules.length) {
            return;
        }
        clearMessages();
        const nextRules = [...state.settings.rules];
        const [rule] = nextRules.splice(fromIndex, 1);
        if (!rule)
            return;
        nextRules.splice(toIndex, 0, rule);
        state.settings.rules = nextRules;
        render();
        focusRuleLabel(toIndex);
        setStatus("ルールの優先順を更新しました。");
    }
    function validateSettings(settings) {
        const byRule = new Map();
        settings.rules.forEach((rule, index) => {
            const messages = [];
            if (!rule.findText.trim()) {
                messages.push("置換前テキストを入力してください。");
            }
            if (rule.matchAllUrls !== true) {
                if (!Array.isArray(rule.urlPatterns) || rule.urlPatterns.length === 0) {
                    messages.push("対象 URL パターンを 1 つ以上入力してください。");
                }
                else {
                    for (const pattern of rule.urlPatterns) {
                        if (!matchPattern.isValidMatchPattern(pattern)) {
                            messages.push(`無効な URL パターンです: ${pattern}`);
                        }
                    }
                }
            }
            if (messages.length > 0) {
                byRule.set(rule.id, messages);
            }
        });
        const valid = byRule.size === 0;
        if (valid) {
            return { valid: true, summary: "", byRule };
        }
        const firstError = byRule.entries().next();
        if (byRule.size === 1 && !firstError.done) {
            const [ruleId, messages] = firstError.value;
            const index = settings.rules.findIndex((rule) => rule.id === ruleId);
            const label = formatRuleLabel(settings.rules[index], index);
            return {
                valid: false,
                summary: `${label}: ${messages[0]}`,
                byRule,
            };
        }
        return {
            valid: false,
            summary: `${byRule.size} 件のルールに入力エラーがあります。各カードの表示を確認してください。`,
            byRule,
        };
    }
    function serializeSettings(settings) {
        return {
            version: shared.SETTINGS_VERSION,
            rules: settings.rules.map((rule) => ({
                enabled: Boolean(rule.enabled),
                label: typeof rule.label === "string" ? rule.label.trim() : "",
                matchAllUrls: rule.matchAllUrls !== false,
                urlPatterns: Array.isArray(rule.urlPatterns)
                    ? rule.urlPatterns.map((value) => String(value).trim()).filter(Boolean)
                    : [],
                findText: typeof rule.findText === "string" ? rule.findText : "",
                replaceText: typeof rule.replaceText === "string" ? rule.replaceText : "",
                caseSensitive: Boolean(rule.caseSensitive),
            })),
        };
    }
    function splitLines(value) {
        return value
            .split(/\r?\n/u)
            .map((line) => line.trim())
            .filter(Boolean);
    }
    function syncUrlPatternsField(matchAllUrls, input, field, hint) {
        input.disabled = matchAllUrls;
        if (field instanceof HTMLElement) {
            field.classList.toggle("is-disabled", matchAllUrls);
        }
        if (hint instanceof HTMLElement) {
            hint.hidden = !matchAllUrls;
        }
    }
    function clearRuleError(ruleId, card, errorList) {
        if (!state.validationErrors.has(ruleId)) {
            return;
        }
        state.validationErrors.delete(ruleId);
        card.classList.remove("has-error");
        errorList.hidden = true;
        errorList.textContent = "";
        elements.errorMessage.textContent = "";
    }
    function focusLastRuleLabel() {
        const cards = elements.rulesList.querySelectorAll(".rule-card");
        focusRuleLabel(cards.length - 1);
    }
    function focusRuleLabel(index) {
        const cards = elements.rulesList.querySelectorAll(".rule-card");
        const card = cards[index];
        if (!(card instanceof HTMLElement)) {
            elements.addRuleButton.focus();
            return;
        }
        const input = card.querySelector('[data-field="label"]');
        if (input instanceof HTMLInputElement) {
            input.focus();
        }
    }
    function formatRuleLabel(rule, index) {
        const label = rule && typeof rule.label === "string" ? rule.label.trim() : "";
        return label || `ルール ${index + 1}`;
    }
    function clearMessages() {
        clearStatusTimer();
        elements.statusMessage.textContent = "";
        elements.statusMessage.classList.remove("is-visible");
        elements.errorMessage.textContent = "";
    }
    function setStatus(message) {
        clearStatusTimer();
        elements.statusMessage.textContent = message;
        elements.statusMessage.classList.add("is-visible");
        elements.errorMessage.textContent = "";
        state.statusTimerId = globalThis.setTimeout(() => {
            state.statusTimerId = null;
            elements.statusMessage.textContent = "";
            elements.statusMessage.classList.remove("is-visible");
        }, STATUS_DISMISS_DELAY_MS);
    }
    function setPendingStatus(message) {
        clearMessages();
        elements.statusMessage.textContent = message;
        elements.statusMessage.classList.add("is-visible");
    }
    function setError(message) {
        clearStatusTimer();
        elements.errorMessage.textContent = message;
        elements.statusMessage.textContent = "";
        elements.statusMessage.classList.remove("is-visible");
    }
    function clearStatusTimer() {
        if (state.statusTimerId === null) {
            return;
        }
        globalThis.clearTimeout(state.statusTimerId);
        state.statusTimerId = null;
    }
})();
