(function () {
    const shared = globalThis.TextReplaceShared;
    const engine = globalThis.TextReplaceEngine;
    if (!shared || !engine) {
        return;
    }
    const FIELD_SYNC_INTERVAL_MS = 700;
    const FULL_SCAN_DELAY_MS = 60;
    const textNodeState = new WeakMap();
    const fieldState = new WeakMap();
    const composingTargets = new WeakSet();
    const editableProcessTimers = new WeakMap();
    let settings = shared.createDefaultSettings();
    let activeRules = [];
    let currentUrl = globalThis.location.href;
    let fullScanTimerId = null;
    let fieldSyncTimerId = null;
    function bootstrap() {
        refreshSettings().then(() => {
            installRouteListeners();
            installStorageListener();
            installEditableListeners();
            installMutationObserver();
            installFieldSyncLoop();
            queueFullScan();
        });
    }
    async function refreshSettings() {
        settings = await shared.loadSettings();
        activeRules = engine.getMatchingRulesForUrl(settings.rules, currentUrl);
    }
    function installStorageListener() {
        chrome.storage.onChanged.addListener((changes, areaName) => {
            if (areaName !== "local" || !changes[shared.STORAGE_KEY]) {
                return;
            }
            settings = shared.normalizeSettings(changes[shared.STORAGE_KEY].newValue);
            activeRules = engine.getMatchingRulesForUrl(settings.rules, currentUrl);
            queueFullScan();
        });
    }
    function installRouteListeners() {
        const originalPushState = history.pushState;
        const originalReplaceState = history.replaceState;
        history.pushState = function pushState() {
            const result = originalPushState.apply(this, arguments);
            handleRouteMaybeChanged();
            return result;
        };
        history.replaceState = function replaceState() {
            const result = originalReplaceState.apply(this, arguments);
            handleRouteMaybeChanged();
            return result;
        };
        globalThis.addEventListener("popstate", handleRouteMaybeChanged);
        globalThis.addEventListener("hashchange", handleRouteMaybeChanged);
        globalThis.addEventListener("pageshow", handleRouteMaybeChanged);
    }
    function installEditableListeners() {
        document.addEventListener("compositionstart", (event) => {
            const target = getManagedEditableTarget(event.target);
            if (target) {
                composingTargets.add(target);
            }
        }, true);
        document.addEventListener("beforeinput", (event) => {
            const editableRoot = engine.getEditableRoot(event.target);
            if (editableRoot && !composingTargets.has(editableRoot)) {
                queueEditableRootProcess(editableRoot);
            }
        }, true);
        document.addEventListener("compositionend", (event) => {
            const target = getManagedEditableTarget(event.target);
            if (!target) {
                return;
            }
            composingTargets.delete(target);
            processManagedEditableTarget(target);
        }, true);
        document.addEventListener("input", (event) => {
            const target = getManagedEditableTarget(event.target);
            if (!target || composingTargets.has(target)) {
                return;
            }
            processManagedEditableTarget(target);
        }, true);
        document.addEventListener("change", (event) => {
            const target = getManagedEditableTarget(event.target);
            if (!target) {
                return;
            }
            composingTargets.delete(target);
            processManagedEditableTarget(target);
        }, true);
    }
    function installMutationObserver() {
        const observer = new MutationObserver(() => {
            handleRouteMaybeChanged();
            queueFullScan();
        });
        observer.observe(document.documentElement, {
            characterData: true,
            childList: true,
            subtree: true,
        });
    }
    function installFieldSyncLoop() {
        if (fieldSyncTimerId !== null) {
            return;
        }
        fieldSyncTimerId = globalThis.setInterval(() => {
            if (document.hidden || activeRules.length === 0) {
                return;
            }
            const root = document.body || document.documentElement;
            processFieldsWithin(root);
            processEditableRootsWithin(root);
        }, FIELD_SYNC_INTERVAL_MS);
    }
    function handleRouteMaybeChanged() {
        if (currentUrl === globalThis.location.href) {
            return;
        }
        currentUrl = globalThis.location.href;
        activeRules = engine.getMatchingRulesForUrl(settings.rules, currentUrl);
        queueFullScan();
    }
    function queueFullScan() {
        if (fullScanTimerId !== null) {
            return;
        }
        fullScanTimerId = globalThis.setTimeout(() => {
            fullScanTimerId = null;
            processSubtree(document.body || document.documentElement);
        }, FULL_SCAN_DELAY_MS);
    }
    function queueEditableRootProcess(root) {
        if (!engine.isEligibleEditableRoot(root)) {
            return;
        }
        const existingTimerId = editableProcessTimers.get(root);
        if (existingTimerId) {
            return;
        }
        const timerId = globalThis.setTimeout(() => {
            editableProcessTimers.delete(root);
            processEditableRoot(root);
        }, 0);
        editableProcessTimers.set(root, timerId);
    }
    function getManagedEditableTarget(target) {
        if (engine.isEligibleField(target)) {
            return target;
        }
        return engine.getEditableRoot(target);
    }
    function processManagedEditableTarget(target) {
        if (engine.isEligibleField(target)) {
            processField(target);
            return;
        }
        const editableRoot = engine.getEditableRoot(target);
        if (editableRoot) {
            queueEditableRootProcess(editableRoot);
        }
    }
    function processSubtree(root) {
        if (!root) {
            return;
        }
        if (root.nodeType === Node.TEXT_NODE) {
            processTextNode(root);
            return;
        }
        if (!(root instanceof Element) &&
            root !== document.body &&
            root !== document.documentElement) {
            return;
        }
        processEditableRootsWithin(root);
        processTextNodesWithin(root);
        processFieldsWithin(root);
    }
    function processEditableRootsWithin(root) {
        const visited = new Set();
        if (engine.isEligibleEditableRoot(root)) {
            visited.add(root);
            processEditableRoot(root);
        }
        const parentEditableRoot = engine.getEditableRoot(root);
        if (parentEditableRoot && !visited.has(parentEditableRoot)) {
            visited.add(parentEditableRoot);
            processEditableRoot(parentEditableRoot);
        }
        if (!(root instanceof Element)) {
            return;
        }
        const editableRoots = root.querySelectorAll("[contenteditable]");
        for (const editableRoot of editableRoots) {
            if (!engine.isEligibleEditableRoot(editableRoot) || visited.has(editableRoot)) {
                continue;
            }
            visited.add(editableRoot);
            processEditableRoot(editableRoot);
        }
    }
    function processEditableRoot(root) {
        if (!engine.isEligibleEditableRoot(root) || composingTargets.has(root)) {
            return;
        }
        const selectionState = captureEditableSelection(root);
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        let textWasChanged = false;
        let node = walker.nextNode();
        while (node) {
            textWasChanged = processEditableTextNode(node) || textWasChanged;
            node = walker.nextNode();
        }
        // A browser-created empty line has no text-node offset to restore to. Keep
        // its native selection unless this pass actually changed displayed text.
        if (textWasChanged) {
            restoreEditableSelection(root, selectionState);
        }
    }
    function processTextNodesWithin(root) {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        let node = walker.nextNode();
        while (node) {
            processTextNode(node);
            node = walker.nextNode();
        }
    }
    function processTextNode(node) {
        if (engine.getEditableRoot(node)) {
            return;
        }
        const previousState = textNodeState.get(node);
        if (!previousState && activeRules.length === 0) {
            return;
        }
        if (engine.shouldSkipTextNode(node) && !previousState) {
            return;
        }
        applyRulesToTextNode(node);
    }
    function processEditableTextNode(node) {
        const previousState = textNodeState.get(node);
        if (!previousState && activeRules.length === 0) {
            return false;
        }
        if (engine.shouldSkipTextNode(node) && !previousState) {
            return false;
        }
        return applyRulesToTextNode(node);
    }
    function applyRulesToTextNode(node) {
        const currentText = node.nodeValue || "";
        const state = getTextState(node, currentText);
        const nextText = engine.applyRulesToText(state.originalText, activeRules);
        state.lastAppliedText = nextText;
        textNodeState.set(node, state);
        if (currentText !== nextText) {
            node.nodeValue = nextText;
            return true;
        }
        return false;
    }
    function getTextState(node, currentText) {
        const previous = textNodeState.get(node);
        if (!previous) {
            return {
                originalText: currentText,
                lastAppliedText: currentText,
            };
        }
        if (currentText !== previous.lastAppliedText) {
            previous.originalText = currentText;
        }
        return previous;
    }
    function processFieldsWithin(root) {
        if (engine.isEligibleField(root)) {
            processField(root);
        }
        if (!(root instanceof Element)) {
            return;
        }
        const fields = root.querySelectorAll("input, textarea");
        for (const field of fields) {
            if (engine.isEligibleField(field)) {
                processField(field);
            }
        }
    }
    function processField(field) {
        const previousState = fieldState.get(field);
        if (!previousState && activeRules.length === 0) {
            return;
        }
        if (composingTargets.has(field)) {
            return;
        }
        if (!engine.isEligibleField(field) && !previousState) {
            return;
        }
        const currentValue = field.value;
        const state = getFieldState(field, currentValue);
        const selectionModel = document.activeElement === field &&
            typeof field.selectionStart === "number" &&
            typeof field.selectionEnd === "number"
            ? getFieldSelectionModel(state, field.selectionStart, field.selectionEnd)
            : null;
        const nextMaps = engine.buildSelectionMaps(state.originalValue, activeRules);
        const nextValue = nextMaps.text;
        state.lastAppliedValue = nextValue;
        state.renderedToOriginalOffsets = nextMaps.renderedToOriginalOffsets;
        fieldState.set(field, state);
        if (currentValue !== nextValue) {
            updateFieldValue(field, nextValue, selectionModel, nextMaps);
        }
    }
    function getFieldState(field, currentValue) {
        const previous = fieldState.get(field);
        if (!previous) {
            return {
                originalValue: currentValue,
                lastAppliedValue: currentValue,
                renderedToOriginalOffsets: engine.createIdentityOffsetMap(currentValue.length),
            };
        }
        if (currentValue !== previous.lastAppliedValue) {
            previous.originalValue = currentValue;
            previous.renderedToOriginalOffsets = engine.createIdentityOffsetMap(currentValue.length);
        }
        return previous;
    }
    function updateFieldValue(field, nextValue, selectionModel, nextMaps) {
        field.value = nextValue;
        if (selectionModel) {
            const safeStart = Math.min(nextMaps.originalToRenderedOffsets[selectionModel.start], nextValue.length);
            const safeEnd = Math.min(nextMaps.originalToRenderedOffsets[selectionModel.end], nextValue.length);
            field.setSelectionRange(safeStart, safeEnd);
        }
    }
    function getFieldSelectionModel(state, renderedStart, renderedEnd) {
        const renderedToOriginalOffsets = state.renderedToOriginalOffsets ||
            engine.createIdentityOffsetMap((state.lastAppliedValue || "").length);
        const safeStart = Math.max(0, Math.min(renderedStart, renderedToOriginalOffsets.length - 1));
        const safeEnd = Math.max(0, Math.min(renderedEnd, renderedToOriginalOffsets.length - 1));
        return {
            start: renderedToOriginalOffsets[safeStart],
            end: renderedToOriginalOffsets[safeEnd],
        };
    }
    function captureEditableSelection(root) {
        const selection = globalThis.getSelection?.();
        if (!selection || selection.rangeCount === 0) {
            return null;
        }
        const range = selection.getRangeAt(0);
        if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) {
            return null;
        }
        const sourceText = serializeRootText(root);
        const startOffset = getTextOffsetFromBoundary(root, range.startContainer, range.startOffset);
        const endOffset = getTextOffsetFromBoundary(root, range.endContainer, range.endOffset);
        if (startOffset === null || endOffset === null) {
            return null;
        }
        return {
            sourceText,
            startOffset,
            endOffset,
            startBoundary: {
                container: range.startContainer,
                offset: range.startOffset,
            },
            endBoundary: {
                container: range.endContainer,
                offset: range.endOffset,
            },
        };
    }
    function restoreEditableSelection(root, selectionState) {
        if (!selectionState || !root.isConnected) {
            return;
        }
        const selection = globalThis.getSelection?.();
        if (!selection) {
            return;
        }
        const startOffset = engine.transformOffset(selectionState.sourceText, selectionState.startOffset, activeRules);
        const endOffset = engine.transformOffset(selectionState.sourceText, selectionState.endOffset, activeRules);
        const startPosition = getPreservedElementBoundary(root, selectionState.startBoundary) ||
            findTextPosition(root, startOffset);
        const endPosition = getPreservedElementBoundary(root, selectionState.endBoundary) ||
            findTextPosition(root, endOffset);
        if (!startPosition || !endPosition) {
            return;
        }
        const range = document.createRange();
        range.setStart(startPosition.container, startPosition.offset);
        range.setEnd(endPosition.container, endPosition.offset);
        selection.removeAllRanges();
        selection.addRange(range);
    }
    function getPreservedElementBoundary(root, boundary) {
        if (!boundary || boundary.container.nodeType === Node.TEXT_NODE) {
            return null;
        }
        const { container, offset } = boundary;
        if (!root.contains(container) ||
            !Number.isInteger(offset) ||
            !container.childNodes ||
            offset < 0 ||
            offset > container.childNodes.length) {
            return null;
        }
        return boundary;
    }
    function getTextOffsetFromBoundary(root, container, offset) {
        const range = document.createRange();
        range.selectNodeContents(root);
        try {
            range.setEnd(container, offset);
        }
        catch (_error) {
            return null;
        }
        return range.toString().length;
    }
    function findTextPosition(root, targetOffset) {
        const safeOffset = Math.max(0, targetOffset);
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        let remaining = safeOffset;
        let lastTextNode = null;
        let node = walker.nextNode();
        while (node) {
            const textLength = (node.nodeValue || "").length;
            if (remaining <= textLength) {
                return {
                    container: node,
                    offset: remaining,
                };
            }
            remaining -= textLength;
            lastTextNode = node;
            node = walker.nextNode();
        }
        if (lastTextNode) {
            return {
                container: lastTextNode,
                offset: (lastTextNode.nodeValue || "").length,
            };
        }
        return {
            container: root,
            offset: root.childNodes.length,
        };
    }
    function serializeRootText(root) {
        const range = document.createRange();
        range.selectNodeContents(root);
        return range.toString();
    }
    bootstrap();
})();
