// 既存の省略可能なruleとnull要素を表す。保存入力の正規化はsettingsが担当する。
type TextReplaceEngineRule = Partial<Pick<TextReplaceRule, "enabled" | "findText" | "replaceText" | "caseSensitive" | "matchAllUrls" | "urlPatterns">>;
type TextReplaceEngineRules = readonly (TextReplaceEngineRule | null | undefined)[];
// 既存のDOMプロパティ読取りに必要な部分だけを表す。EventTargetには実行時guard後に対応する。
type TextReplaceNodeTarget = { nodeType?: number; parentElement?: HTMLElement | null };
// Only these properties are read for a candidate text node.
type TextReplaceTextNode = Pick<Node, "nodeType" | "nodeValue"> & {
  parentElement: { closest(selector: string): unknown } | null;
};
type TextReplaceSelectionMaps = { text: string; originalToRenderedOffsets: number[]; renderedToOriginalOffsets: number[] };
type TextReplaceEngineApi = {
  applyRulesToText(text: string, rules: TextReplaceEngineRules): string;
  applyRulesToText<T extends null | undefined>(text: T, rules: TextReplaceEngineRules): T;
  getMatchingRulesForUrl(rules: TextReplaceEngineRules | null | undefined, url: string): TextReplaceEngineRule[];
  getEditableRoot(target: EventTarget | TextReplaceNodeTarget | null | undefined): HTMLElement | null;
  isEligibleField(element: unknown): element is HTMLInputElement | HTMLTextAreaElement;
  isEligibleEditableRoot(element: unknown): boolean;
  shouldSkipTextNode(node: TextReplaceTextNode | null | undefined): boolean;
  buildSelectionMaps(text: string | null | undefined, rules: TextReplaceEngineRules): TextReplaceSelectionMaps;
  mapBoundary(text: string, rules: TextReplaceEngineRules, offset: number, inverse: boolean): number;
  createIdentityOffsetMap(length: number): number[];
  transformOffset(text: string | null | undefined, offset: number, rules: TextReplaceEngineRules): number;
  transformSelectionRange(text: string, startOffset: number, endOffset: number, rules: TextReplaceEngineRules): { start: number; end: number };
};
declare var TextReplaceEngine: TextReplaceEngineApi;
(function () {
  const TEXT_INPUT_TYPES = new Set(["text", "search", "email", "url", "tel"]);
  const SKIPPED_TEXT_CONTAINER_SELECTOR =
    "script, style, noscript, textarea, select, option, code, pre";

  function getMatchingRulesForUrl(rules: TextReplaceEngineRules | null | undefined, url: string): TextReplaceEngineRule[] {
    if (!Array.isArray(rules)) {
      return [];
    }

    return rules.filter((rule: TextReplaceEngineRule | null | undefined): rule is TextReplaceEngineRule => {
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

      return rule.urlPatterns.some((pattern: string) =>
        globalThis.TextReplaceMatchPattern.matchesPattern(pattern, url)
      );
    });
  }

  function applyRulesToText(text: string, rules: TextReplaceEngineRules): string;
  function applyRulesToText<T extends null | undefined>(text: T, rules: TextReplaceEngineRules): T;
  function applyRulesToText(text: string | null | undefined, rules: TextReplaceEngineRules): string | null | undefined {
    if (typeof text !== "string" || !text) {
      return text;
    }

    let next = text;
    for (const rule of rules) {
      if (!rule || !rule.findText) {
        continue;
      }

      next = replaceLiteralText(
        next,
        rule.findText,
        rule.replaceText || "",
        rule.caseSensitive !== false
      );
    }

    return next;
  }

  function replaceLiteralText(text: string, findText: string, replaceText: string, caseSensitive: boolean, onMatch?: (source: number, rendered: number) => void): string {
    if (findText === "") {
      return text;
    }

    if (caseSensitive && !onMatch) {
      return text.split(findText).join(replaceText);
    }

    const foldedText = caseSensitive ? text : foldAsciiToLowerCase(text);
    const foldedNeedle = caseSensitive ? findText : foldAsciiToLowerCase(findText);

    let searchStart = 0;
    let result = "";

    while (searchStart < text.length) {
      const matchIndex = foldedText.indexOf(foldedNeedle, searchStart);
      if (matchIndex === -1) {
        result += text.slice(searchStart);
        break;
      }

      result += text.slice(searchStart, matchIndex);
      onMatch?.(matchIndex, result.length);
      result += replaceText;
      searchStart = matchIndex + findText.length;
    }

    return result;
  }

  // A route transition can remove one rule while retaining another.
  // Walk only actual matches on selection boundaries. A prefix-length
  // lookup is ambiguous when a later match contracts or removes text.
  function mapBoundary(text: string, rules: TextReplaceEngineRules, offset: number, inverse: boolean) {
    const steps = [];
    let value = text;
    for (const rule of rules) {
      if (!rule?.findText) continue;
      const replacement = rule.replaceText ?? "";
      const matches: { from: number; to: number }[] = [];
      value = replaceLiteralText(value, rule.findText, replacement, rule.caseSensitive !== false,
        (source, rendered) => matches.push(inverse ? { from: rendered, to: source } : { from: source, to: rendered }));
      const left = rule.findText.length;
      const right = replacement.length;
      steps.push({ matches, before: inverse ? right : left, after: inverse ? left : right });
    }
    if (offset <= 0) return 0;
    if (offset >= (inverse ? value.length : text.length)) return inverse ? text.length : value.length;
    if (inverse) steps.reverse();
    for (const { matches, before, after } of steps) {
      let delta = 0;
      for (const { from, to } of matches) {
        if (offset < from) break;
        if (offset < from + before) {
          delta = to + Math.min(offset - from, after) - offset;
          break;
        }
        delta = to + after - (from + before);
      }
      offset += delta;
    }
    return offset;
  }

  function foldAsciiToLowerCase(text: string): string {
    let result = "";

    for (let index = 0; index < text.length; index += 1) {
      const code = text.charCodeAt(index);
      if (code >= 65 && code <= 90) {
        result += String.fromCharCode(code + 32);
      } else {
        result += text.charAt(index);
      }
    }

    return result;
  }

  function shouldSkipTextNode(node: TextReplaceTextNode | null | undefined): boolean {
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

  function isEligibleField(element: unknown): element is HTMLInputElement | HTMLTextAreaElement {
    if (!(element instanceof HTMLElement)) {
      return false;
    }

    // :disabled includes inherited fieldset state and the first legend exception.
    if (element instanceof HTMLTextAreaElement) {
      return !element.readOnly && !element.matches(":disabled");
    }

    if (!(element instanceof HTMLInputElement)) {
      return false;
    }

    return (
      TEXT_INPUT_TYPES.has(element.type) &&
      !element.readOnly &&
      !element.matches(":disabled")
    );
  }

  function isEligibleEditableRoot(element: unknown): boolean {
    return (
      element instanceof HTMLElement &&
      hasEditableAttribute(element) &&
      element.isContentEditable &&
      !element.closest(SKIPPED_TEXT_CONTAINER_SELECTOR)
    );
  }

  function getEditableRoot(target: EventTarget | TextReplaceNodeTarget | null | undefined): HTMLElement | null {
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

  function transformOffset(text: string | null | undefined, offset: number, rules: TextReplaceEngineRules): number {
    if (typeof text !== "string") {
      return 0;
    }

    const safeOffset = Math.max(0, Math.min(offset, text.length));
    return applyRulesToText(text.slice(0, safeOffset), rules).length;
  }

  function transformSelectionRange(text: string, startOffset: number, endOffset: number, rules: TextReplaceEngineRules): { start: number; end: number } {
    const maps = buildSelectionMaps(text, rules);
    return {
      start: maps.originalToRenderedOffsets[Math.max(0, Math.min(startOffset, text.length))] ?? transformOffset(text, startOffset, rules),
      end: maps.originalToRenderedOffsets[Math.max(0, Math.min(endOffset, text.length))] ?? transformOffset(text, endOffset, rules),
    };
  }

  function buildSelectionMaps(text: string | null | undefined, rules: TextReplaceEngineRules): TextReplaceSelectionMaps {
    if (typeof text !== "string") {
      return {
        text: "",
        originalToRenderedOffsets: [0],
        renderedToOriginalOffsets: [0],
      };
    }

    const originalToRenderedOffsets = new Array<number>(text.length + 1);
    for (let index = 0; index <= text.length; index += 1) {
      originalToRenderedOffsets[index] = applyRulesToText(text.slice(0, index), rules).length;
    }

    const transformedText = applyRulesToText(text, rules);
    const renderedToOriginalOffsets = new Array<number>(transformedText.length + 1);
    let originalOffset = 0;

    for (let renderedOffset = 0; renderedOffset <= transformedText.length; renderedOffset += 1) {
      while (
        originalOffset < originalToRenderedOffsets.length - 1 &&
        (originalToRenderedOffsets[originalOffset] ?? transformOffset(text, originalOffset, rules)) < renderedOffset
      ) {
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

  function createIdentityOffsetMap(length: number): number[] {
    return Array.from({ length: length + 1 }, (_value, index) => index);
  }

  function hasEditableAttribute(element: HTMLElement): boolean {
    const value = element.getAttribute("contenteditable");
    return value !== null && value.toLowerCase() !== "false";
  }

  function normalizeElementTarget(target: EventTarget | TextReplaceNodeTarget | null | undefined): HTMLElement | null | undefined {
    if (target instanceof HTMLElement) {
      return target;
    }

    if (target && "parentElement" in target) {
      if (target.nodeType === Node.TEXT_NODE || target.parentElement instanceof HTMLElement) {
        return target.parentElement;
      }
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
    mapBoundary,
    createIdentityOffsetMap,
    transformOffset,
    transformSelectionRange,
  };
})();
