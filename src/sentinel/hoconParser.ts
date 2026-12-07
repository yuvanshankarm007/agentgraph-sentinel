import { load as loadYaml } from 'js-yaml';

export interface HoconParseResult {
  data: Record<string, unknown>;
  resolvedSubstitutions: string[];
  warnings: string[];
}

/**
 * Strips `#` and `//` line comments outside quoted strings and triple-quoted blocks.
 */
function stripHoconComments(input: string): string {
  let out = '';
  let i = 0;
  let inSingle = false;
  let inDouble = false;
  let inTriple = false;

  while (i < input.length) {
    if (!inSingle && !inDouble && input.slice(i, i + 3) === '"""') {
      inTriple = !inTriple;
      out += '"""';
      i += 3;
      continue;
    }
    if (inTriple) {
      out += input[i];
      i += 1;
      continue;
    }
    const ch = input[i];
    const prev = i > 0 ? input[i - 1] : '';
    if (ch === '"' && !inSingle && prev !== '\\') {
      inDouble = !inDouble;
      out += ch;
      i += 1;
      continue;
    }
    if (ch === "'" && !inDouble && prev !== '\\') {
      inSingle = !inSingle;
      out += ch;
      i += 1;
      continue;
    }
    if (!inSingle && !inDouble) {
      if (ch === '#' || (ch === '/' && input[i + 1] === '/')) {
        while (i < input.length && input[i] !== '\n') {
          i += 1;
        }
        continue;
      }
    }
    out += ch;
    i += 1;
  }
  return out;
}

/**
 * Converts HOCON triple-quoted strings (`"""..."""`) into standard JSON escaped strings.
 */
function normalizeTripleQuotes(input: string): string {
  return input.replace(/"""([\s\S]*?)"""/g, (_match, body: string) => {
    return JSON.stringify(body.trim());
  });
}

/**
 * Recursive-descent HOCON-subset parser supporting:
 * - JSON objects & arrays
 * - `key = value`, `key: value`, `key { ... }` (missing colon)
 * - Unquoted keys (including dotted paths like `llm_config.model_name`)
 * - Optional commas between newline-separated members
 * - Optional outer `{ ... }` wrapper
 */
export function parseHoconLike(raw: string): Record<string, unknown> {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error('Empty HOCON/JSON input.');
  }

  // Fast path: strict JSON
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // Fall through to full HOCON parser
    }
  }

  const cleaned = normalizeTripleQuotes(stripHoconComments(trimmed));
  let pos = 0;
  const len = cleaned.length;

  function skipWsAndCommas(consumeCommas = false): void {
    while (pos < len) {
      const ch = cleaned[pos];
      if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
        pos += 1;
      } else if (consumeCommas && ch === ',') {
        pos += 1;
      } else {
        break;
      }
    }
  }

  function parseString(quote: string): string {
    pos += 1; // skip opening quote
    let res = '';
    while (pos < len) {
      const ch = cleaned[pos];
      if (ch === '\\') {
        const next = cleaned[pos + 1] ?? '';
        if (next === 'n') res += '\n';
        else if (next === 't') res += '\t';
        else if (next === 'r') res += '\r';
        else res += next;
        pos += 2;
        continue;
      }
      if (ch === quote) {
        pos += 1;
        return res;
      }
      res += ch;
      pos += 1;
    }
    throw new Error('Unterminated string literal in HOCON.');
  }

  function parseBareWord(stopChars: string): string {
    const start = pos;
    let interpDepth = 0;
    while (pos < len) {
      if (cleaned[pos] === '$' && cleaned[pos + 1] === '{') {
        interpDepth += 1;
        pos += 2;
        continue;
      }
      if (interpDepth > 0) {
        if (cleaned[pos] === '}') {
          interpDepth -= 1;
        }
        pos += 1;
        continue;
      }
      if (stopChars.includes(cleaned[pos])) {
        break;
      }
      pos += 1;
    }
    return cleaned.slice(start, pos).trim();
  }

  function parseValue(): unknown {
    skipWsAndCommas(false);
    if (pos >= len) throw new Error('Unexpected end of HOCON while reading value.');
    const ch = cleaned[pos];
    if (ch === '{') return parseObject(true);
    if (ch === '[') return parseArray();
    if (ch === '"' || ch === "'") return parseString(ch);

    // Read until newline, comma, or closing brace/bracket
    const rawAtom = parseBareWord('\n\r,}]:');
    if (rawAtom === 'true') return true;
    if (rawAtom === 'false') return false;
    if (rawAtom === 'null') return null;
    if (/^-?\d+(\.\d+)?$/.test(rawAtom)) return Number(rawAtom);
    if (!rawAtom) {
      throw new Error(`Unexpected token '${cleaned[pos] ?? 'EOF'}' at offset ${pos}`);
    }
    return rawAtom;
  }

  function parseArray(): unknown[] {
    pos += 1; // skip '['
    const arr: unknown[] = [];
    while (pos < len) {
      skipWsAndCommas(true);
      if (cleaned[pos] === ']') {
        pos += 1;
        return arr;
      }
      arr.push(parseValue());
    }
    throw new Error('Unterminated array in HOCON.');
  }

  function assignPath(target: Record<string, unknown>, keyPath: string, val: unknown): void {
    const parts = keyPath.split('.').filter(Boolean);
    if (parts.length <= 1) {
      target[keyPath] = val;
      return;
    }
    let cursor = target;
    for (let idx = 0; idx < parts.length - 1; idx += 1) {
      const part = parts[idx];
      const existing = cursor[part];
      if (!existing || typeof existing !== 'object' || Array.isArray(existing)) {
        cursor[part] = {};
      }
      cursor = cursor[part] as Record<string, unknown>;
    }
    cursor[parts[parts.length - 1]] = val;
  }

  function parseObject(expectClosingBrace: boolean): Record<string, unknown> {
    if (expectClosingBrace) pos += 1; // skip '{'
    const obj: Record<string, unknown> = {};
    while (pos < len) {
      skipWsAndCommas(true);
      if (pos >= len) {
        if (expectClosingBrace) throw new Error('Unterminated object in HOCON.');
        return obj;
      }
      if (expectClosingBrace && cleaned[pos] === '}') {
        pos += 1;
        return obj;
      }

      const key =
        cleaned[pos] === '"' || cleaned[pos] === "'"
          ? parseString(cleaned[pos])
          : parseBareWord(' \t\r\n=:{},[]');

      if (!key) {
        throw new Error(`Expected property key at offset ${pos}`);
      }

      skipWsAndCommas(false);
      const next = cleaned[pos];
      if (next === '=' || next === ':') {
        pos += 1;
        skipWsAndCommas(false);
        const val = parseValue();
        assignPath(obj, key, val);
      } else if (next === '{') {
        const val = parseObject(true);
        assignPath(obj, key, val);
      } else {
        throw new Error(`Expected '=', ':', or '{' after key '${key}' at offset ${pos}`);
      }
    }
    return obj;
  }

  skipWsAndCommas(false);
  if (cleaned[pos] === '{') {
    return parseObject(true);
  }
  return parseObject(false);
}

/**
 * Resolves `commondefs.replacement_strings`, `commondefs.replacement_values`, and `${...}`
 * substitutions into a flat, data-only JSON structure as required by MVP Profile 0.3 §2.
 */
export function resolveHoconNetwork(raw: string): HoconParseResult {
  const warnings: string[] = [];
  const includeMatches = [...raw.matchAll(/include\s+(?:required\s*\(\s*|url\s*\(\s*)?["']([^"']+)["']/g)];
  if (includeMatches.length > 0) {
    for (const m of includeMatches) {
      warnings.push(
        `Stripped local/remote include directive "${m[1]}" — MVP Profile 0.3 requires build-time resolved data-only JSON.`
      );
    }
  }

  const strippedIncludes = raw.replace(
    /^\s*include\s+(?:required\s*\(\s*|url\s*\(\s*)?["'][^"']+["']\s*\)?\s*$/gm,
    ''
  );

  let parsed: Record<string, unknown>;
  try {
    parsed = parseHoconLike(strippedIncludes);
  } catch (err) {
    // Try YAML fallback for mixed configs
    const yamlLoaded = loadYaml(strippedIncludes);
    if (yamlLoaded && typeof yamlLoaded === 'object' && !Array.isArray(yamlLoaded)) {
      parsed = yamlLoaded as Record<string, unknown>;
    } else {
      throw err;
    }
  }

  const commondefs = (parsed.commondefs ?? {}) as Record<string, unknown>;
  const repStrings = (commondefs.replacement_strings ?? {}) as Record<string, unknown>;
  const repValues = (commondefs.replacement_values ?? {}) as Record<string, unknown>;

  const lookupMap: Record<string, unknown> = {
    ...repStrings,
    ...repValues,
  };

  // Also register dotted paths from root for `${a.b}` resolution
  const flatten = (obj: Record<string, unknown>, prefix = ''): void => {
    for (const [k, v] of Object.entries(obj)) {
      if (k === 'commondefs') continue;
      const path = prefix ? `${prefix}.${k}` : k;
      if (v !== null && typeof v !== 'object') {
        if (!(path in lookupMap)) lookupMap[path] = v;
      } else if (v && typeof v === 'object' && !Array.isArray(v)) {
        flatten(v as Record<string, unknown>, path);
      }
    }
  };
  flatten(parsed);

  const resolvedSubstitutions: string[] = [];

  const resolveNode = (node: unknown): unknown => {
    if (typeof node === 'string') {
      const exactMatch = node.match(/^\$\{([^}]+)\}$/);
      if (exactMatch) {
        const key = exactMatch[1].trim();
        if (key in lookupMap) {
          resolvedSubstitutions.push(key);
          return structuredClone(lookupMap[key]);
        }
        warnings.push(`Unresolved HOCON substitution \${${key}} left verbatim.`);
        return node;
      }
      return node.replace(/\$\{([^}]+)\}/g, (full, keyRaw: string) => {
        const key = keyRaw.trim();
        if (key in lookupMap) {
          resolvedSubstitutions.push(key);
          return String(lookupMap[key]);
        }
        warnings.push(`Unresolved HOCON substitution \${${key}} left verbatim.`);
        return full;
      });
    }
    if (Array.isArray(node)) {
      return node.map(resolveNode);
    }
    if (node && typeof node === 'object') {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
        if (k === 'commondefs') continue; // resolved away for portable output
        out[k] = resolveNode(v);
      }
      return out;
    }
    return node;
  };

  const resolved = resolveNode(parsed) as Record<string, unknown>;
  return {
    data: resolved,
    resolvedSubstitutions: [...new Set(resolvedSubstitutions)],
    warnings,
  };
}
