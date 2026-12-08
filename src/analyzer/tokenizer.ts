import type { TokenEstimate } from './types.ts';

// Standard chat-completion framing overhead per message (role + header/delimiter tokens)
export const DEFAULT_MESSAGE_FRAMING_TOKENS = 4;

// Multi-char operators commonly merged into single BPE tokens
const MULTI_CHAR_OPS =
  /^(?:===|!==|>>>|<<=|>>=|\.\.\.|=>|->|<=|>=|==|!=|&&|\|\||\+=|-=|\*=|\/=|::|<\/|\/>|\/\*\*|\*\/|\/\/|```)/;

// Matches CJK unified ideographs, Hiragana, Katakana, Hangul
const CJK_RE = /^[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]+/;

// Matches ASCII / Latin words (including apostrophe contractions like don't)
const WORD_RE = /^[A-Za-zÀ-ÖØ-öø-ÿ]+(?:'[A-Za-z]+)?/;

// Matches numeric runs (including optional decimal/thousands separators)
const NUMBER_RE = /^\d+(?:[.,]\d+)*/;

// Matches indentation / newline runs
const NEWLINE_RE = /^\r?\n+/;
const INDENT_RE = /^[ \t]{2,}/;

function estimateWordSubtokens(word: string): number {
  if (word.length <= 6) return 1;

  // Split camelCase / PascalCase into sub-identifiers first (common in code)
  const camelParts = word.split(/(?<=[a-z])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])/);
  if (camelParts.length > 1) {
    let total = 0;
    for (const part of camelParts) {
      total += part.length <= 6 ? 1 : Math.ceil(part.length / 4.5);
    }
    return total;
  }

  return Math.ceil(word.length / 4.5);
}

/**
 * Estimates BPE-like token count for a text string without external dependencies.
 * Accounts for prose words, camelCase/code identifiers, numbers, operators,
 * indentation/newlines, CJK characters, and emoji/non-ASCII UTF-8 bytes.
 */
export function estimateTextTokens(text: string): number {
  if (!text) return 0;

  let tokens = 0;
  let i = 0;

  while (i < text.length) {
    const slice = text.slice(i);

    // Single spaces before words are typically absorbed by BPE leading-space tokens
    if (slice[0] === ' ' && slice[1] !== ' ' && slice[1] !== '\t') {
      i += 1;
      continue;
    }

    const nlMatch = NEWLINE_RE.exec(slice);
    if (nlMatch) {
      tokens += nlMatch[0].replace(/\r/g, '').length;
      i += nlMatch[0].length;
      continue;
    }

    const indentMatch = INDENT_RE.exec(slice);
    if (indentMatch) {
      tokens += Math.max(1, Math.ceil(indentMatch[0].length / 4));
      i += indentMatch[0].length;
      continue;
    }

    const wordMatch = WORD_RE.exec(slice);
    if (wordMatch) {
      tokens += estimateWordSubtokens(wordMatch[0]);
      i += wordMatch[0].length;
      continue;
    }

    const numMatch = NUMBER_RE.exec(slice);
    if (numMatch) {
      const digitsOnly = numMatch[0].replace(/[.,]/g, '');
      const separators = numMatch[0].length - digitsOnly.length;
      tokens += Math.ceil(digitsOnly.length / 3) + separators;
      i += numMatch[0].length;
      continue;
    }

    const cjkMatch = CJK_RE.exec(slice);
    if (cjkMatch) {
      tokens += Math.ceil(cjkMatch[0].length * 1.5);
      i += cjkMatch[0].length;
      continue;
    }

    const opMatch = MULTI_CHAR_OPS.exec(slice);
    if (opMatch) {
      tokens += 1;
      i += opMatch[0].length;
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
  return trimmed.split(/\s+/).length;
}

export function makeExcerpt(text: string, maxLength = 96): string {
  const singleLine = text.replace(/\s+/g, ' ').trim();
  if (singleLine.length <= maxLength) return singleLine;
  return `${singleLine.slice(0, maxLength - 1).trimEnd()}…`;
}
