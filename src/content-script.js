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
    const compositionChanges = new WeakMap();
    let observer;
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
            if (areaName !== "local")
                return;
            const change = changes[shared.STORAGE_KEY];
            if (!change) {
                return;
            }
            settings = shared.normalizeSettings(change.newValue);
            activeRules = engine.getMatchingRulesForUrl(settings.rules, currentUrl);
            queueFullScan();
        });
    }
    function listenForEntryChanges(target) {
        // The page and the content script have separate JavaScript worlds.
        if ("navigation" in target && target.navigation instanceof EventTarget) {
            target.navigation.addEventListener("currententrychange", handleRouteMaybeChanged);
        }
    }
    function installRouteListeners() {
        listenForEntryChanges(globalThis);
        const originalPushState = history.pushState;
        const originalReplaceState = history.replaceState;
        history.pushState = function pushState(...args) {
            const result = originalPushState.apply(this, args);
            handleRouteMaybeChanged();
            return result;
        };
        history.replaceState = function replaceState(...args) {
            const result = originalReplaceState.apply(this, args);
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
                compositionChanges.set(target, new Set());
            }
        }, true);
        document.addEventListener("beforeinput", (event) => {
            const target = getManagedEditableTarget(event.target);
            if (!target || composingTargets.has(target))
                return;
            handleRouteMaybeChanged();
            // Restore the selected text before the browser applies the edit.
            if (engine.isEligibleField(target)) {
                const state = fieldState.get(target);
                if (state && rulesChanged(state.rules))
                    restoreField(target, state, null);
            }
            else {
                processManagedEditableTarget(target);
            }
        }, true);
        document.addEventListener("compositionend", (event) => {
            const target = getManagedEditableTarget(event.target);
            if (!target) {
                return;
            }
            composingTargets.delete(target);
            processManagedEditableTarget(target, event.data ? event : null);
            compositionChanges.delete(target);
        }, true);
        document.addEventListener("input", (event) => {
            const target = getManagedEditableTarget(event.target);
            if (!target || composingTargets.has(target)) {
                return;
            }
            processManagedEditableTarget(target, event);
        }, true);
        document.addEventListener("change", (event) => {
            const target = getManagedEditableTarget(event.target);
            if (!target) {
                return;
            }
            if (!composingTargets.has(target))
                processManagedEditableTarget(target);
        }, true);
    }
    function installMutationObserver() {
        observer = new MutationObserver((changes) => {
            collectChanges(changes);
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
            if (document.hidden)
                return;
            // Also cover engines with no Navigation API and changes while hidden.
            handleRouteMaybeChanged();
            if (activeRules.length === 0) {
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
            handleRouteMaybeChanged();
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
            handleRouteMaybeChanged();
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
    // The URL can change more than once before a scan. Compare with the
    // ordered rules that produced this particular value, not the last URL.
    function rulesChanged(previous) {
        return previous !== activeRules && (previous.length !== activeRules.length ||
            previous.some((rule, index) => rule !== activeRules[index]));
    }
    function inputData(edit) {
        return edit && "data" in edit && typeof edit.data === "string" ? edit.data : null;
    }
    // If no beforeinput arrived, distinguish a full overwrite from a known
    // prefix/suffix insertion. Unknown edits take precedence over saved text.
    function transition(original, shown, current, rules, edit) {
        const data = inputData(edit);
        const append = !!(data && shown && current === shown + data);
        const prepend = !!(data && shown && current === data + shown && !append);
        const recover = (!edit && current === shown) || append || prepend;
        const prefix = prepend ? data : "";
        const suffix = append ? data : "";
        const source = recover ? prefix + original + suffix : current;
        const next = engine.applyRulesToText(source, activeRules);
        const map = (offset) => {
            let at = offset;
            if (recover && offset > prefix.length) {
                const relative = offset - prefix.length;
                at = prefix.length + (relative >= shown.length
                    ? original.length + relative - shown.length
                    : engine.mapBoundary(original, rules, relative, true));
            }
            return engine.mapBoundary(source, activeRules, at, false);
        };
        return { source, next, map };
    }
    function restoreField(field, state, edit) {
        const current = field.value;
        const { source, next, map } = transition(state.originalValue, state.lastAppliedValue, current, state.rules, edit);
        if (activeRules.length) {
            fieldState.set(field, { rules: activeRules, originalValue: source, lastAppliedValue: next,
                renderedToOriginalOffsets: engine.buildSelectionMaps(source, activeRules).renderedToOriginalOffsets });
        }
        else {
            fieldState.delete(field);
        }
        if (next === current)
            return;
        const start = field.selectionStart;
        const end = field.selectionEnd;
        const direction = field.selectionDirection ?? "none";
        field.value = next;
        if (start !== null && end !== null)
            field.setSelectionRange(map(start), map(end), direction);
    }
    function restoreEditedText(node, next, map) {
        if (node.nodeValue === next)
            return;
        const selection = globalThis.getSelection?.();
        const anchor = selection?.anchorNode;
        const focus = selection?.focusNode;
        if (!selection || !anchor || !focus || (anchor !== node && focus !== node)) {
            node.nodeValue = next;
            return;
        }
        const start = anchor === node ? map(selection.anchorOffset) : selection.anchorOffset;
        const end = focus === node ? map(selection.focusOffset) : selection.focusOffset;
        node.nodeValue = next;
        selection.setBaseAndExtent(anchor, start, focus, end);
    }
    function collectChanges(changes, root, targets) {
        for (const change of changes) {
            if (change.type !== "characterData")
                continue;
            const node = change.target;
            if (root?.contains(node))
                targets?.add(node);
            const editor = engine.getEditableRoot(node);
            if (editor)
                compositionChanges.get(editor)?.add(node);
        }
    }
    function editedNodes(root, nodes, edit) {
        // An input event may run before the observer callback. Keep composition
        // records across tasks, and still schedule a scan for unrelated changes.
        const changed = compositionChanges.get(root) ?? new Set();
        const changes = observer?.takeRecords() ?? [];
        if (changes.length) {
            collectChanges(changes, root, changed);
            queueFullScan();
        }
        if (nodes.some((node) => changed.has(node)))
            return changed;
        const data = inputData(edit);
        if (data) {
            const matches = nodes.filter((node) => node.nodeValue === data);
            if (matches.length)
                return new Set(matches);
        }
        const focus = globalThis.getSelection?.()?.focusNode;
        if (focus?.nodeType === Node.TEXT_NODE && root.contains(focus))
            return new Set([focus]);
        // With no identifiable target, avoid reverting a possible user edit.
        return new Set(nodes);
    }
    function restoreEditableRoot(root, edit) {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        const nodes = [];
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            const state = textNodeState.get(node);
            if (state && rulesChanged(state.rules))
                nodes.push(node);
        }
        if (!nodes.length)
            return;
        const edited = edit && editedNodes(root, nodes, edit);
        for (const node of nodes) {
            const state = textNodeState.get(node);
            if (!state)
                continue;
            const { source, next, map } = transition(state.originalText, state.lastAppliedText, node.nodeValue ?? "", state.rules, edited?.has(node) ? edit : null);
            if (activeRules.length) {
                textNodeState.set(node, { rules: activeRules, originalText: source, lastAppliedText: next });
            }
            else {
                textNodeState.delete(node);
            }
            restoreEditedText(node, next, map);
        }
    }
    function processManagedEditableTarget(target, edit = null) {
        handleRouteMaybeChanged();
        if (engine.isEligibleField(target)) {
            processField(target, edit);
            return;
        }
        const editableRoot = engine.getEditableRoot(target);
        if (editableRoot) {
            restoreEditableRoot(editableRoot, edit);
            if (activeRules.length)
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
        restoreEditableRoot(root, null);
        if (!activeRules.length)
            return;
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
        state.rules = activeRules;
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
                rules: activeRules,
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
    function processField(field, edit = null) {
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
        if (previousState && rulesChanged(previousState.rules)) {
            restoreField(field, previousState, edit);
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
        state.rules = activeRules;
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
                rules: activeRules,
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
        const direction = field.selectionDirection ?? "none";
        field.value = nextValue;
        if (selectionModel) {
            const safeStart = Math.min(nextMaps.originalToRenderedOffsets[selectionModel.start] ?? selectionModel.start, nextValue.length);
            const safeEnd = Math.min(nextMaps.originalToRenderedOffsets[selectionModel.end] ?? selectionModel.end, nextValue.length);
            field.setSelectionRange(safeStart, safeEnd, direction);
        }
    }
    function getFieldSelectionModel(state, renderedStart, renderedEnd) {
        const renderedToOriginalOffsets = state.renderedToOriginalOffsets ||
            engine.createIdentityOffsetMap((state.lastAppliedValue || "").length);
        const safeStart = Math.max(0, Math.min(renderedStart, renderedToOriginalOffsets.length - 1));
        const safeEnd = Math.max(0, Math.min(renderedEnd, renderedToOriginalOffsets.length - 1));
        return {
            start: renderedToOriginalOffsets[safeStart] ?? safeStart,
            end: renderedToOriginalOffsets[safeEnd] ?? safeEnd,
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
