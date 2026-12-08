import type { TokenEstimate } from './types.ts';

// Standard chat-completion framing overhead per message (role + header/delimiter tokens)
export const DEFAULT_MESSAGE_FRAMING_TOKENS = 4;

// Sticky (y-flag) regexes allow O(N) zero-copy scanning without slicing the string.
const MULTI_CHAR_OPS =
  /===|!==|>>>|<<=|>>=|\.\.\.|=>|->|<=|>=|==|!=|&&|\|\||\+=|-=|\*=|\/=|::|<\/|\/>|\/\*\*|\*\/|\/\/|```/y;

const CJK_RE = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]+/y;

const WORD_RE = /[A-Za-zÀ-ÖØ-öø-ÿ]+(?:'[A-Za-z]+)?/y;

const NUMBER_RE = /\d+(?:[.,]\d+)*/y;

const NEWLINE_RE = /\r?\n+/y;

const INDENT_RE = /[ \t]{2,}/y;

function estimateWordSubtokens(word: string): number {
  if (word.length <= 6) return 1;

  // Split camelCase / PascalCase into sub-identifiers first (common in code)
  let hasCaseBoundary = false;
  for (let j = 1; j < word.length; j++) {
    const prev = word.charCodeAt(j - 1);
    const curr = word.charCodeAt(j);
    if (prev >= 97 && prev <= 122 && curr >= 65 && curr <= 90) {
      hasCaseBoundary = true;
      break;
    }
  }

  if (hasCaseBoundary) {
    const camelParts = word.split(/(?<=[a-z])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])/);
    if (camelParts.length > 1) {
      let total = 0;
      for (const part of camelParts) {
        total += part.length <= 6 ? 1 : Math.ceil(part.length / 4.5);
      }
      return total;
    }
  }

  return Math.ceil(word.length / 4.5);
}

/**
 * Estimates BPE-like token count for a text string in O(N) time with zero substring slicing.
 * Accounts for prose words, camelCase/code identifiers, numbers, operators,
 * indentation/newlines, CJK characters, and emoji/non-ASCII UTF-8 bytes.
 */
export function estimateTextTokens(text: string): number {
  if (!text) return 0;

  let tokens = 0;
  let i = 0;
  const len = text.length;

  while (i < len) {
    const chCode = text.charCodeAt(i);

    // Single spaces before words are typically absorbed by BPE leading-space tokens
    if (chCode === 32 && i + 1 < len) {
      const nextCode = text.charCodeAt(i + 1);
      if (nextCode !== 32 && nextCode !== 9) {
        i += 1;
        continue;
      }
    }

    if (chCode === 10 || chCode === 13) {
      NEWLINE_RE.lastIndex = i;
      const nlMatch = NEWLINE_RE.exec(text);
      if (nlMatch) {
        const raw = nlMatch[0];
        let nlCount = 0;
        for (let k = 0; k < raw.length; k++) {
          if (raw.charCodeAt(k) === 10) nlCount++;
        }
        tokens += Math.max(1, nlCount);
        i = NEWLINE_RE.lastIndex;
        continue;
      }
    }

    if (chCode === 32 || chCode === 9) {
      INDENT_RE.lastIndex = i;
      const indentMatch = INDENT_RE.exec(text);
      if (indentMatch) {
        tokens += Math.max(1, Math.ceil(indentMatch[0].length / 4));
        i = INDENT_RE.lastIndex;
        continue;
      }
    }

    // Fast path for ASCII letters & Latin extended
    if (
      (chCode >= 65 && chCode <= 90) ||
      (chCode >= 97 && chCode <= 122) ||
      (chCode >= 192 && chCode <= 255)
    ) {
      WORD_RE.lastIndex = i;
      const wordMatch = WORD_RE.exec(text);
      if (wordMatch) {
        tokens += estimateWordSubtokens(wordMatch[0]);
        i = WORD_RE.lastIndex;
        continue;
      }
    }

    // Fast path for digits
    if (chCode >= 48 && chCode <= 57) {
      NUMBER_RE.lastIndex = i;
      const numMatch = NUMBER_RE.exec(text);
      if (numMatch) {
        const raw = numMatch[0];
        let digits = 0;
        let seps = 0;
        for (let k = 0; k < raw.length; k++) {
          const c = raw.charCodeAt(k);
          if (c >= 48 && c <= 57) digits++;
          else seps++;
        }
        tokens += Math.ceil(digits / 3) + seps;
        i = NUMBER_RE.lastIndex;
        continue;
      }
    }

    // CJK characters
    if (chCode >= 0x3040) {
      CJK_RE.lastIndex = i;
      const cjkMatch = CJK_RE.exec(text);
      if (cjkMatch) {
        tokens += Math.ceil(cjkMatch[0].length * 1.5);
        i = CJK_RE.lastIndex;
        continue;
      }
    }

    // Multi-char operators
    MULTI_CHAR_OPS.lastIndex = i;
    const opMatch = MULTI_CHAR_OPS.exec(text);
    if (opMatch) {
      tokens += 1;
      i = MULTI_CHAR_OPS.lastIndex;
      continue;
    }

    // Surrogate pairs (emoji and astral-plane Unicode symbols)
    const codePoint = text.codePointAt(i) ?? 0;
    if (codePoint > 0xffff) {
      tokens += 2;
      i += 2;
      continue;
    }

    // Non-ASCII single code unit
    if (codePoint > 127) {
      tokens += 1.5;
      i += 1;
      continue;
    }

    // Single ASCII punctuation / symbol / tab
    tokens += 1;
    i += 1;
  }

  return Math.max(1, Math.round(tokens));
}

export function estimateMessageTokens(
  content: string,
  reportedTokens?: number,
  framingTokens = DEFAULT_MESSAGE_FRAMING_TOKENS,
): TokenEstimate {
  const contentTokens = estimateTextTokens(content);
  const totalTokens = contentTokens + framingTokens;
  return {
    contentTokens,
    framingTokens,
    totalTokens,
    ...(reportedTokens !== undefined ? { reportedTokens } : {}),
  };
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  let words = 0;
  let inWord = false;
  for (let i = 0; i < trimmed.length; i++) {
    const c = trimmed.charCodeAt(i);
    const isSpace = c === 32 || c === 9 || c === 10 || c === 13;
    if (!isSpace && !inWord) {
      words++;
      inWord = true;
    } else if (isSpace) {
      inWord = false;
    }
  }
  return words;
}

export function makeExcerpt(text: string, maxLength = 96): string {
  // Only scan a bounded prefix so multi-megabyte messages don't allocate huge normalized copies
  const sample = text.length > maxLength * 4 ? text.slice(0, maxLength * 4) : text;
  const singleLine = sample.replace(/\s+/g, ' ').trim();
  if (singleLine.length <= maxLength && text.length <= maxLength * 4) return singleLine;
  return `${singleLine.slice(0, maxLength - 1).trimEnd()}…`;
}
