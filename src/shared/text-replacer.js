(function () {
    const TEXT_INPUT_TYPES = new Set(["text", "search", "email", "url", "tel"]);
    const SKIPPED_TEXT_CONTAINER_SELECTOR = "script, style, noscript, textarea, select, option, code, pre";
    function getMatchingRulesForUrl(rules, url) {
        if (!Array.isArray(rules)) {
            return [];
        }
        return rules.filter((rule) => {
            if (!rule || !rule.enabled) {
                return false;
            }
            if (!rule.findText) {
                return false;
            }
            if (rule.matchAllUrls !== false) {
                return true;
            }
            if (!Array.isArray(rule.urlPatterns) || rule.urlPatterns.length === 0) {
                return false;
            }
            return rule.urlPatterns.some((pattern) => globalThis.TextReplaceMatchPattern.matchesPattern(pattern, url));
        });
    }
    function applyRulesToText(text, rules) {
        if (typeof text !== "string" || !text) {
            return text;
        }
        let next = text;
        for (const rule of rules) {
            if (!rule || !rule.findText) {
                continue;
            }
            next = replaceLiteralText(next, rule.findText, rule.replaceText || "", rule.caseSensitive !== false);
        }
        return next;
    }
    function replaceLiteralText(text, findText, replaceText, caseSensitive) {
        if (findText === "") {
            return text;
        }
        if (caseSensitive) {
            return text.split(findText).join(replaceText);
        }
        const foldedText = foldAsciiToLowerCase(text);
        const foldedNeedle = foldAsciiToLowerCase(findText);
        let searchStart = 0;
        let result = "";
        while (searchStart < text.length) {
            const matchIndex = foldedText.indexOf(foldedNeedle, searchStart);
            if (matchIndex === -1) {
                result += text.slice(searchStart);
                break;
            }
            result += text.slice(searchStart, matchIndex);
            result += replaceText;
            searchStart = matchIndex + findText.length;
        }
        return result;
    }
    function foldAsciiToLowerCase(text) {
        let result = "";
        for (let index = 0; index < text.length; index += 1) {
            const code = text.charCodeAt(index);
            if (code >= 65 && code <= 90) {
                result += String.fromCharCode(code + 32);
            }
            else {
                result += text.charAt(index);
            }
        }
        return result;
    }
    function shouldSkipTextNode(node) {
        if (!node || node.nodeType !== Node.TEXT_NODE) {
            return true;
        }
        const parent = node.parentElement;
        if (!parent) {
            return true;
        }
        if (!node.nodeValue || !node.nodeValue.trim()) {
            return true;
        }
        if (parent.closest(SKIPPED_TEXT_CONTAINER_SELECTOR)) {
            return true;
        }
        return false;
    }
    function isEligibleField(element) {
        if (!(element instanceof HTMLElement)) {
            return false;
        }
        if (element instanceof HTMLTextAreaElement) {
            return !element.readOnly && !element.disabled;
        }
        if (!(element instanceof HTMLInputElement)) {
            return false;
        }
        return (TEXT_INPUT_TYPES.has(element.type) &&
            !element.readOnly &&
            !element.disabled);
    }
    function isEligibleEditableRoot(element) {
        return (element instanceof HTMLElement &&
            hasEditableAttribute(element) &&
            element.isContentEditable &&
            !element.closest(SKIPPED_TEXT_CONTAINER_SELECTOR));
    }
    function getEditableRoot(target) {
        let element = normalizeElementTarget(target);
        while (element) {
            const editableAttr = element.getAttribute("contenteditable");
            if (editableAttr && editableAttr.toLowerCase() === "false") {
                return null;
            }
            if (isEligibleEditableRoot(element)) {
                return element;
            }
            element = element.parentElement;
        }
        return null;
    }
    function transformOffset(text, offset, rules) {
        if (typeof text !== "string") {
            return 0;
        }
        const safeOffset = Math.max(0, Math.min(offset, text.length));
        return applyRulesToText(text.slice(0, safeOffset), rules).length;
    }
    function transformSelectionRange(text, startOffset, endOffset, rules) {
        const maps = buildSelectionMaps(text, rules);
        return {
            start: maps.originalToRenderedOffsets[Math.max(0, Math.min(startOffset, text.length))],
            end: maps.originalToRenderedOffsets[Math.max(0, Math.min(endOffset, text.length))],
        };
    }
    function buildSelectionMaps(text, rules) {
        if (typeof text !== "string") {
            return {
                text: "",
                originalToRenderedOffsets: [0],
                renderedToOriginalOffsets: [0],
            };
        }
        const originalToRenderedOffsets = new Array(text.length + 1);
        for (let index = 0; index <= text.length; index += 1) {
            originalToRenderedOffsets[index] = applyRulesToText(text.slice(0, index), rules).length;
        }
        const transformedText = applyRulesToText(text, rules);
        const renderedToOriginalOffsets = new Array(transformedText.length + 1);
        let originalOffset = 0;
        for (let renderedOffset = 0; renderedOffset <= transformedText.length; renderedOffset += 1) {
            while (originalOffset < originalToRenderedOffsets.length - 1 &&
                originalToRenderedOffsets[originalOffset] < renderedOffset) {
                originalOffset += 1;
            }
            renderedToOriginalOffsets[renderedOffset] = originalOffset;
        }
        return {
            text: transformedText,
            originalToRenderedOffsets,
            renderedToOriginalOffsets,
        };
    }
    function createIdentityOffsetMap(length) {
        return Array.from({ length: length + 1 }, (_value, index) => index);
    }
    function hasEditableAttribute(element) {
        const value = element.getAttribute("contenteditable");
        return value !== null && value.toLowerCase() !== "false";
    }
    function normalizeElementTarget(target) {
        if (target instanceof HTMLElement) {
            return target;
        }
        if (target && target.nodeType === Node.TEXT_NODE) {
            return target.parentElement;
        }
        if (target && target.parentElement instanceof HTMLElement) {
            return target.parentElement;
        }
        return null;
    }
    globalThis.TextReplaceEngine = {
        applyRulesToText,
        getMatchingRulesForUrl,
        getEditableRoot,
        isEligibleField,
        isEligibleEditableRoot,
        shouldSkipTextNode,
        buildSelectionMaps,
        createIdentityOffsetMap,
        transformOffset,
        transformSelectionRange,
    };
})();
