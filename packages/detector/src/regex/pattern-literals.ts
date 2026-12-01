/** Escapes that stand for a class, an assertion or a character nobody writes in a secret. */
const NON_LITERAL_ESCAPE = /[A-Za-z0-9]/;
const COUNTED = /^\{\d+(?:,\d*)?\}/;

/** Index right after the class that starts at `start`. */
function classEnd(pattern: string, start: number): number {
  for (let i = start + 1; i < pattern.length; i++) {
    if (pattern[i] === '\\') {
      i++;
    } else if (pattern[i] === ']') {
      return i + 1;
    }
  }
  return pattern.length;
}

/**
 * The text a pattern spells out, for a search for secrets pasted into it. Classes, groups,
 * alternatives and counts become line breaks: `key="([a-z]{32})"` describes a secret and is none.
 * `.`, `+`, `?` and the like stay, because pasted secrets contain them unescaped.
 */
export function patternLiterals(pattern: string): string {
  let out = '';
  let i = 0;
  while (i < pattern.length) {
    const char = pattern.charAt(i);
    const count = char === '{' ? COUNTED.exec(pattern.slice(i, i + 16)) : null;
    if (char === '\\') {
      const escaped = pattern.charAt(i + 1);
      out += NON_LITERAL_ESCAPE.test(escaped) ? '\n' : escaped;
      i += 2;
    } else if (char === '[') {
      out += '\n';
      i = classEnd(pattern, i);
    } else if (count) {
      out += '\n';
      i += count[0].length;
    } else {
      out += '()|'.includes(char) ? '\n' : char;
      i++;
    }
  }
  return out;
}
