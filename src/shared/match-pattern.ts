type ParsedHostPattern =
  | { type: "file" | "any-host"; host?: never }
  | { type: "subdomain-host" | "exact-host"; host: string };

declare var TextReplaceMatchPattern: {
  isValidMatchPattern(pattern: string): boolean;
  matchesPattern(pattern: string, urlString: string): boolean;
};

(function () {
  const MATCH_PATTERN_REGEX =
    /^(?<scheme>\*|http|https|file):\/\/(?<hostPort>[^/]*)(?<path>\/.*)$/;

  function isValidMatchPattern(pattern: string): boolean {
    if (pattern === "<all_urls>") {
      return true;
    }

    const match = pattern.match(MATCH_PATTERN_REGEX);
    if (!match || !match.groups) {
      return false;
    }

    const { scheme, hostPort, path } = match.groups;
    if (scheme === undefined || hostPort === undefined || path === undefined) return false;
    const parsed = parseHostPort(scheme, hostPort);
    if (!path || !path.startsWith("/")) {
      return false;
    }

    if (!parsed) {
      return false;
    }

    return true;
  }

  function matchesPattern(pattern: string, urlString: string): boolean {
    if (pattern === "<all_urls>") {
      return true;
    }

    if (!isValidMatchPattern(pattern)) {
      return false;
    }

    let url: URL;
    try {
      url = new URL(urlString);
    } catch (_error) {
      return false;
    }

    const match = pattern.match(MATCH_PATTERN_REGEX);
    if (!match || !match.groups) {
      return false;
    }

    const { scheme, hostPort, path } = match.groups;
    if (scheme === undefined || hostPort === undefined || path === undefined) return false;
    const parsed = parseHostPort(scheme, hostPort);
    if (!parsed) {
      return false;
    }

    if (!matchesScheme(scheme, url.protocol)) {
      return false;
    }

    if (!matchesHost(parsed, url.hostname, url.protocol)) {
      return false;
    }

    return matchesPath(path, url.pathname);
  }

  function matchesScheme(patternScheme: string, protocol: string): boolean {
    const normalized = protocol.replace(":", "");
    if (patternScheme === "*") {
      return normalized === "http" || normalized === "https";
    }

    return patternScheme === normalized;
  }

  function matchesHost(parsedPattern: ParsedHostPattern, hostname: string, protocol: string): boolean {
    if (protocol === "file:") {
      return parsedPattern.type === "file";
    }

    if (parsedPattern.type === "any-host") {
      return true;
    }

    if (parsedPattern.type === "subdomain-host") {
      const suffix = parsedPattern.host;
      return hostname === suffix || hostname.endsWith(`.${suffix}`);
    }

    return hostname === parsedPattern.host;
  }

  function matchesPath(patternPath: string, actualPath: string): boolean {
    const escaped = patternPath
      .split("*")
      .map(escapeRegExp)
      .join(".*");
    const regex = new RegExp(`^${escaped}$`);
    return regex.test(actualPath);
  }

  function escapeRegExp(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function parseHostPort(scheme: string, hostPort: string): ParsedHostPattern | null {
    if (scheme === "file") {
      return hostPort === "" ? { type: "file" } : null;
    }

    if (!hostPort) {
      return null;
    }

    if (hostPort === "*:*") {
      return { type: "any-host" };
    }

    if (hostPort === "*") {
      return { type: "any-host" };
    }

    if (hostPort.includes(":")) {
      return null;
    }

    if (hostPort.startsWith("*.")) {
      const host = hostPort.slice(2);
      if (!host || host.includes("*")) {
        return null;
      }

      return {
        type: "subdomain-host",
        host,
      };
    }

    if (hostPort.includes("*")) {
      return null;
    }

    return {
      type: "exact-host",
      host: hostPort,
    };
  }

  globalThis.TextReplaceMatchPattern = {
    isValidMatchPattern,
    matchesPattern,
  };
})();
