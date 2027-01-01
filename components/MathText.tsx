import React from 'react';
import katex from 'katex';
import 'katex/dist/katex.min.css';

export interface MathSegment {
  type: 'text' | 'math';
  value: string;
}

const LATEX_COMMAND_REGEX =
  /\\(?:frac|dfrac|tfrac|cfrac|sqrt|pi|times|div|cdot|pm|mp|le|leq|ge|geq|neq|ne|approx|equiv|propto|infty|theta|alpha|beta|gamma|delta|epsilon|varepsilon|zeta|eta|iota|kappa|lambda|mu|nu|xi|rho|sigma|tau|upsilon|phi|varphi|chi|psi|omega|Gamma|Delta|Theta|Lambda|Xi|Pi|Sigma|Upsilon|Phi|Psi|Omega|int|iint|iiint|oint|sum|prod|lim|sin|cos|tan|cot|sec|csc|arcsin|arccos|arctan|sinh|cosh|tanh|log|ln|exp|vec|hat|bar|tilde|dot|ddot|overline|underline|left|right|rightarrow|leftarrow|leftrightarrow|Rightarrow|Leftarrow|Leftrightarrow|to|mapsto|text|mathrm|mathbf|mathit|mathbb|mathcal|circ|degree|angle|triangle|perp|parallel|in|notin|subset|subseteq|cup|cap|emptyset|forall|exists|partial|nabla|hbar|ell|Re|Im|,|;|!|\s)/;

const BRACED_SCRIPT_REGEX = /(?:^|[^\\])[\^_]\{[^}]+\}/;

/**
 * Counts consecutive backslashes immediately preceding `index`.
 */
function isEscaped(str: string, index: number): boolean {
  let backslashes = 0;
  let i = index - 1;
  while (i >= 0 && str[i] === '\\') {
    backslashes++;
    i--;
  }
  return backslashes % 2 === 1;
}

/**
 * Finds all unescaped `$` positions in a string.
 */
function findUnescapedDollarIndices(str: string): number[] {
  const indices: number[] = [];
  for (let i = 0; i < str.length; i++) {
    if (str[i] === '$' && !isEscaped(str, i)) {
      indices.push(i);
    }
  }
  return indices;
}

/**
 * Unescapes `\$` -> `$` in plain text ONLY, preserving all other backslashes verbatim.
 */
function unescapePlainDollar(text: string): string {
  return text.replace(/\\\$/g, '$');
}

/**
 * Consumes a balanced `{...}` or `[...]` block starting at `idx`.
 * Returns the index immediately after the closing bracket, or `idx` if not matched.
 */
function consumeBracketed(str: string, idx: number, openChar: '{' | '[', closeChar: '}' | ']'): number {
  if (idx >= str.length || str[idx] !== openChar) return idx;
  let depth = 0;
  let i = idx;
  while (i < str.length) {
    const ch = str[i];
    if (ch === '\\') {
      i += 2;
      continue;
    }
    if (ch === openChar) depth++;
    else if (ch === closeChar) {
      depth--;
      if (depth === 0) return i + 1;
    }
    i++;
  }
  return idx;
}

/**
 * Checks if text at `pos` looks like a continuation of a math expression after whitespace
 * (e.g. `+ \sqrt{2}`, `x^2\,dx`, `10^{-3}`, `= 5`), NOT an ordinary English/Hindi word.
 */
function matchMathContinuationAfterSpace(str: string, spacePos: number): number {
  let i = spacePos;
  while (i < str.length && str[i] === ' ') i++;
  if (i >= str.length || i === spacePos) return -1;

  // Don't cross into Devanagari or newlines
  if (/[\n\r\u0900-\u097F]/.test(str[i])) return -1;

  const rest = str.slice(i);

  // Explicit LaTeX command or binary math operator (e.g. `+ \sqrt{2}`, `= 5`, `\times`)
  if (/^(?:\\|[=+\-*<>^_({[])/.test(rest)) {
    return i;
  }

  // Short math operand followed by math syntax (e.g. `x^2`, `10^{-3}`, `x\,dx`)
  if (/^[A-Za-z0-9]+[\^_\\]/.test(rest)) {
    return i;
  }

  // Number or single variable followed by space + math operator (e.g. `5 +`, `x =`)
  if (/^(?:[0-9]+(?:\.[0-9]+)?|[A-Za-z])(?:\s*[=+\-*^_\\])/.test(rest)) {
    return i;
  }

  return -1;
}

/**
 * Consumes a LaTeX-only span starting at a trigger (`\command` or `^{...}` / `_{...}`).
 * Returns `{ start, end }` covering the formula without absorbing surrounding prose words.
 */
function consumeFallbackLatexSpan(str: string, triggerStart: number): { start: number; end: number } {
  // 1. Expand left slightly over tightly attached math prefix (no spaces, no Devanagari, no prose words)
  let start = triggerStart;
  while (start > 0) {
    const ch = str[start - 1];
    if (/[0-9=+\-*/^_({\[.,|]/.test(ch)) {
      start--;
      continue;
    }
    // Single math variable letter attached to operator or digit (e.g. `v=\sqrt{2gh}`, `2x^{2}`, `mv^2`)
    if (/[A-Za-z]/.test(ch)) {
      // Look left to check if this is part of an English word separated by space (like `is` or `Find`)
      let wordStart = start - 1;
      while (wordStart > 0 && /[A-Za-z]/.test(str[wordStart - 1])) {
        wordStart--;
      }
      const wordLen = start - wordStart;
      // Only absorb short math variable(s) (1-2 chars like `v`, `m`, `mv`, `dx`, `sin`) if NOT preceded by space+lowercase prose word
      // Actually if preceded by whitespace or start of string and wordLen <= 2 and followed directly by math operator/backslash/script, e.g. `v=` or `mv^2` or `x^2`:
      const prevCharBeforeWord = wordStart > 0 ? str[wordStart - 1] : '';
      if (wordLen <= 2 && (!prevCharBeforeWord || /[\s({\[=+\-*/]/.test(prevCharBeforeWord))) {
        start = wordStart;
        continue;
      }
      break;
    }
    break;
  }

  // 2. Expand right over LaTeX commands, balanced braces, math symbols, digits, and short math variables
  let i = triggerStart;
  while (i < str.length) {
    const ch = str[i];

    if (ch === '\n' || ch === '\r' || /[\u0900-\u097F]/.test(ch)) {
      break;
    }

    if (ch === '\\') {
      i++;
      if (i < str.length) {
        if (/[A-Za-z]+/.test(str.slice(i))) {
          const cmdMatch = str.slice(i).match(/^[A-Za-z]+/);
          if (cmdMatch) {
            i += cmdMatch[0].length;
          }
        } else {
          // Escaped punctuation/spacing like `\,`, `\;`, `\{`, `\\`
          i++;
        }
      }
      // Consume optional `[...]` then any `{...}` args (e.g. `\sqrt[3]{x}`, `\frac{a}{b}`)
      while (i < str.length) {
        if (str[i] === '[') {
          const next = consumeBracketed(str, i, '[', ']');
          if (next > i) { i = next; continue; }
        }
        if (str[i] === '{') {
          const next = consumeBracketed(str, i, '{', '}');
          if (next > i) { i = next; continue; }
        }
        break;
      }
      continue;
    }

    if (ch === '{') {
      const next = consumeBracketed(str, i, '{', '}');
      if (next > i) {
        i = next;
        continue;
      }
      break;
    }

    if (ch === '^' || ch === '_') {
      i++;
      if (i < str.length) {
        if (str[i] === '{') {
          const next = consumeBracketed(str, i, '{', '}');
          if (next > i) { i = next; continue; }
        } else if (str[i] === '\\') {
          continue;
        } else if (/[A-Za-z0-9+\-*']/.test(str[i])) {
          i++;
          continue;
        }
      }
      continue;
    }

    if (/[0-9=+\-*/<>()[\]|.,!']/.test(ch)) {
      // Avoid grabbing trailing sentence period/comma followed by space+text or end
      if ((ch === '.' || ch === ',') && (i + 1 >= str.length || /[\s]/.test(str[i + 1]))) {
        // Check if comma is inside math like `\,` (already handled) or `f(x, y)`
        const nextCont = str[i + 1] === ' ' ? matchMathContinuationAfterSpace(str, i + 1) : -1;
        if (nextCont === -1) break;
      }
      i++;
      continue;
    }

    if (/[A-Za-z]/.test(ch)) {
      // Check how long this alphabetic run is
      let endAlpha = i;
      while (endAlpha < str.length && /[A-Za-z]/.test(str[endAlpha])) endAlpha++;
      const runLen = endAlpha - i;
      const nextCh = str[endAlpha] || '';
      // If it's a long English word not followed by `^`/`_`/`(`, stop before it
      if (runLen >= 3 && !/[\^_(]/.test(nextCh)) {
        break;
      }
      // If it's 1-2 letters (e.g. `mv`, `gh`, `dx`, `r`), accept if attached to math (`^`, `_`, `\`, `)`, etc.) or end of math
      i = endAlpha;
      continue;
    }

    if (ch === ' ') {
      const nextIdx = matchMathContinuationAfterSpace(str, i);
      if (nextIdx !== -1) {
        i = nextIdx;
        continue;
      }
      break;
    }

    break;
  }

  // Trim trailing whitespace or dangling punctuation
  while (i > start && str[i - 1] === ' ') i--;
  return { start, end: i };
}

/**
 * Fallback parser for legacy rows without `$` delimiters.
 * Extracts only LaTeX formula spans while keeping prose and Unicode chemistry untouched.
 */
function parseFallbackLatex(text: string): MathSegment[] {
  if (!LATEX_COMMAND_REGEX.test(text) && !BRACED_SCRIPT_REGEX.test(text)) {
    return [{ type: 'text', value: text }];
  }

  const segments: MathSegment[] = [];
  let cursor = 0;

  while (cursor < text.length) {
    const remaining = text.slice(cursor);
    const cmdMatch = remaining.match(LATEX_COMMAND_REGEX);
    const scriptMatch = remaining.match(/[\^_]\{[^}]+\}/);

    let nextIdx = -1;
    if (cmdMatch && cmdMatch.index !== undefined) {
      nextIdx = cursor + cmdMatch.index;
    }
    if (scriptMatch && scriptMatch.index !== undefined) {
      const sIdx = cursor + scriptMatch.index;
      if (nextIdx === -1 || sIdx < nextIdx) {
        nextIdx = sIdx;
      }
    }

    if (nextIdx === -1) {
      if (cursor < text.length) {
        segments.push({ type: 'text', value: text.slice(cursor) });
      }
      break;
    }

    const { start, end } = consumeFallbackLatexSpan(text, nextIdx);
    const actualStart = Math.max(cursor, start);
    if (actualStart > cursor) {
      segments.push({ type: 'text', value: text.slice(cursor, actualStart) });
    }
    if (end > actualStart) {
      segments.push({ type: 'math', value: text.slice(actualStart, end) });
      cursor = end;
    } else {
      // Safety guard to guarantee forward progress
      segments.push({ type: 'text', value: text.slice(cursor, nextIdx + 1) });
      cursor = nextIdx + 1;
    }
  }

  return segments.length > 0 ? segments : [{ type: 'text', value: text }];
}

/**
 * Splits a string on unescaped `$` signs into alternating plain-text and inline-math segments.
 * Never removes, replaces, or doubles backslashes inside formulas or normal text.
 * If no paired unescaped `$` delimiters exist, runs safe fallback LaTeX extraction.
 */
export function parseMathSegments(rawText: string): MathSegment[] {
  if (!rawText) return [];
  const text = String(rawText);

  const dollarIndices = findUnescapedDollarIndices(text);

  // Need at least one open+close pair of unescaped `$` signs
  if (dollarIndices.length < 2) {
    return parseFallbackLatex(text);
  }

  const segments: MathSegment[] = [];
  let cursor = 0;

  // Pair unescaped `$` delimiters: (0,1), (2,3), ...
  const pairCount = Math.floor(dollarIndices.length / 2);
  for (let p = 0; p < pairCount; p++) {
    const openIdx = dollarIndices[p * 2];
    const closeIdx = dollarIndices[p * 2 + 1];

    if (openIdx > cursor) {
      const plain = unescapePlainDollar(text.slice(cursor, openIdx));
      if (plain) segments.push({ type: 'text', value: plain });
    }

    const mathContent = text.slice(openIdx + 1, closeIdx);
    if (mathContent.length > 0) {
      segments.push({ type: 'math', value: mathContent });
    } else {
      // Empty `$$` edge case: preserve cleanly
      segments.push({ type: 'text', value: '' });
    }

    cursor = closeIdx + 1;
  }

  if (cursor < text.length) {
    const tail = unescapePlainDollar(text.slice(cursor));
    if (tail) segments.push({ type: 'text', value: tail });
  }

  return segments;
}

function renderKatexHtml(formula: string): string | null {
  try {
    return katex.renderToString(formula, {
      throwOnError: false,
      displayMode: false,
      strict: 'ignore',
    });
  } catch {
    return null;
  }
}

interface MathTextProps {
  text?: string | null;
  className?: string;
  preserveLineBreaks?: boolean;
}

export const MathText: React.FC<MathTextProps> = ({
  text,
  className = '',
  preserveLineBreaks = true,
}) => {
  if (text === null || text === undefined || text === '') {
    return null;
  }

  const segments = parseMathSegments(String(text));

  return (
    <span className={`math-text-root ${className}`.trim()}>
      {segments.map((seg, idx) => {
        if (seg.type === 'math') {
          const html = renderKatexHtml(seg.value);
          if (!html) {
            // Safe fallback to raw text if KaTeX ever throws
            return <React.Fragment key={idx}>{seg.value}</React.Fragment>;
          }
          const isLongFormula = seg.value.length > 42;
          return (
            <span
              key={idx}
              className={
                isLongFormula
                  ? 'math-inline-scroll inline-block max-w-full overflow-x-auto align-middle py-0.5'
                  : 'math-inline align-baseline'
              }
              dangerouslySetInnerHTML={{ __html: html }}
            />
          );
        }

        if (!preserveLineBreaks || !seg.value.includes('\n')) {
          return <React.Fragment key={idx}>{seg.value}</React.Fragment>;
        }

        const lines = seg.value.split('\n');
        return (
          <React.Fragment key={idx}>
            {lines.map((line, lineIdx) => (
              <React.Fragment key={lineIdx}>
                {line}
                {lineIdx < lines.length - 1 && <br />}
              </React.Fragment>
            ))}
          </React.Fragment>
        );
      })}
    </span>
  );
};
