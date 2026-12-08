import type { InputFormat, MessageRole, ParseResult, RawMessage } from './types.ts';

type JsonRecord = Record<string, unknown>;

const MAX_DETAILED_WARNINGS = 25;

function getFileExtension(filePath: string): string {
  const base = filePath.split(/[\\/]/).pop() ?? '';
  const dotIdx = base.lastIndexOf('.');
  if (dotIdx <= 0) return '';
  return base.slice(dotIdx).toLowerCase();
}

function stripBom(content: string): string {
  return content.charCodeAt(0) === 0xfeff ? content.slice(1) : content;
}

class WarningCollector {
  private items: string[] = [];
  private overflowCount = 0;

  push(message: string): void {
    if (this.items.length < MAX_DETAILED_WARNINGS) {
      this.items.push(message);
    } else {
      this.overflowCount += 1;
    }
  }

  toArray(): string[] {
    if (this.overflowCount === 0) return this.items;
    return [
      ...this.items,
      `… and ${this.overflowCount.toLocaleString()} additional parse warnings omitted.`,
    ];
  }
}

const ROLE_ALIASES: Record<string, MessageRole> = {
  user: 'user',
  human: 'user',
  prompter: 'user',
  person: 'user',
  prompt: 'user',
  question: 'user',
  instruction: 'user',
  client: 'user',
  customer: 'user',
  requester: 'user',
  assistant: 'assistant',
  ai: 'assistant',
  bot: 'assistant',
  chatbot: 'assistant',
  agent: 'assistant',
  model: 'assistant',
  response: 'assistant',
  answer: 'assistant',
  chatgpt: 'assistant',
  gpt: 'assistant',
  claude: 'assistant',
  gemini: 'assistant',
  bard: 'assistant',
  bing: 'assistant',
  llama: 'assistant',
  vicuna: 'assistant',
  system: 'system',
  sys: 'system',
  developer: 'system',
  tool: 'tool',
  function: 'tool',
  functioncall: 'tool',
  observation: 'tool',
  toolcall: 'tool',
  toolresponse: 'tool',
};

const TURN_ARRAY_KEYS = [
  'conversations',
  'conversation',
  'messages',
  'chat_messages',
  'dialog',
  'dialogue',
  'dialog_history',
  'dialogue_history',
  'utterances',
  'turns',
  'chat',
  'chat_history',
  'history',
  'chosen',
] as const;

const TURN_ARRAY_KEY_SET = new Set<string>(TURN_ARRAY_KEYS);

export function detectInputFormat(filePath: string, rawContent: string): InputFormat {
  const clean = stripBom(rawContent);
  const ext = getFileExtension(filePath);
  if (ext === '.jsonl' || ext === '.ndjson') return 'jsonl';
  if (ext === '.json') return 'json';
  if (ext === '.csv') return 'csv';
  if (ext === '.tsv') return 'tsv';

  const trimmed = clean.trimStart();
  if (trimmed.startsWith('[')) {
    try {
      JSON.parse(trimmed);
      return 'json';
    } catch {
      // Bracketed timestamps like [2026-12-07T08:00:00Z] are plain-text logs, not JSON arrays.
    }
  }
  if (trimmed.startsWith('{')) {
    const firstNonEmpty = trimmed.split(/\r?\n/).find((line) => line.trim().length > 0);
    const secondNonEmpty = trimmed
      .split(/\r?\n/)
      .filter((line) => line.trim().length > 0)[1];
    if (firstNonEmpty && secondNonEmpty) {
      try {
        JSON.parse(firstNonEmpty);
        JSON.parse(secondNonEmpty);
        return 'jsonl';
      } catch {
        // Fall through to full-document JSON check
      }
    }
    try {
      JSON.parse(trimmed);
      return 'json';
    } catch {
      // Not valid JSON
    }
  }

  const firstLine = trimmed.split(/\r?\n/, 1)[0] ?? '';
  if (
    /\t/.test(firstLine) &&
    /(role|prompt|message|content|conversation|dialog|instruction|question)/i.test(firstLine)
  ) {
    return 'tsv';
  }
  if (
    /,/.test(firstLine) &&
    /(role|prompt|message|content|timestamp|conversation|dialog|instruction|question)/i.test(
      firstLine,
    )
  ) {
    return 'csv';
  }

  return 'text';
}

export function parseChatLog(
  rawContent: string,
  filePath: string,
  forcedFormat?: InputFormat,
): ParseResult {
  const clean = stripBom(rawContent);
  const format = forcedFormat ?? detectInputFormat(filePath, clean);

  switch (format) {
    case 'jsonl':
      return parseJsonLinesWithFallback(clean, Boolean(forcedFormat));
    case 'json':
      return parseJsonDocumentWithFallback(clean, Boolean(forcedFormat));
    case 'csv':
      return parseDelimited(clean, ',', 'csv');
    case 'tsv':
      return parseDelimited(clean, '\t', 'tsv');
    case 'text':
      return parsePlainTextLog(clean);
  }
}

function normalizeRole(raw: unknown): MessageRole | undefined {
  if (raw === null || raw === undefined) return undefined;

  // Handle nested author objects (e.g. ChatGPT export: { role: "user", name: null })
  if (typeof raw === 'object' && !Array.isArray(raw)) {
    const obj = raw as JsonRecord;
    return normalizeRole(obj.role ?? obj.name ?? obj.type ?? obj.from ?? obj.sender);
  }

  // Handle numeric speaker IDs (e.g. MultiWOZ / DailyDialog: 0 = user, 1 = assistant)
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    if (raw === 0) return 'user';
    if (raw === 1) return 'assistant';
    return undefined;
  }

  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim().toLowerCase();
  if (trimmed === '0' || trimmed === 'speaker_0' || trimmed === 'speaker0' || trimmed === 'user_0') {
    return 'user';
  }
  if (trimmed === '1' || trimmed === 'speaker_1' || trimmed === 'speaker1' || trimmed === 'bot_1') {
    return 'assistant';
  }

  const cleaned = trimmed.replace(/[^a-z]/g, '');
  if (ROLE_ALIASES[cleaned]) return ROLE_ALIASES[cleaned];

  // Substring fallback for model-specific speaker labels like "gpt-4", "claude-3", "llama2", "user_1"
  if (/(?:human|user|prompter|customer)/.test(cleaned)) return 'user';
  if (/(?:assistant|gpt|claude|gemini|llama|mistral|deepseek|vicuna|alpaca|bot|model|ai)/.test(cleaned)) {
    return 'assistant';
  }
  if (/(?:system|developer)/.test(cleaned)) return 'system';
  if (/(?:tool|function|observation)/.test(cleaned)) return 'tool';

  return undefined;
}

function parseTimestamp(raw: unknown): Date | undefined {
  if (raw === null || raw === undefined || raw === '') return undefined;

  if (raw instanceof Date) {
    return Number.isNaN(raw.getTime()) ? undefined : raw;
  }

  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    // Handle both epoch seconds (< 1e12) and epoch milliseconds (>= 1e12)
    const ms = raw < 1e12 ? raw * 1000 : raw;
    const date = new Date(ms);
    return Number.isNaN(date.getTime()) ? undefined : date;
  }

  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return undefined;
    if (/^\d+(\.\d+)?$/.test(trimmed)) {
      const numeric = Number(trimmed);
      if (Number.isFinite(numeric) && numeric > 0) {
        const ms = numeric < 1e12 ? numeric * 1000 : numeric;
        const date = new Date(ms);
        return Number.isNaN(date.getTime()) ? undefined : date;
      }
    }
    const normalized = trimmed.includes('T') ? trimmed : trimmed.replace(' ', 'T');
    const date = new Date(normalized);
    if (!Number.isNaN(date.getTime())) return date;

    const fallback = new Date(trimmed);
    return Number.isNaN(fallback.getTime()) ? undefined : fallback;
  }

  return undefined;
}

function extractTextContent(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value === null || value === undefined) return '';
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);

  if (Array.isArray(value)) {
    return value
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part === 'object') {
          const obj = part as JsonRecord;
          if (typeof obj.text === 'string') return obj.text;
          if (typeof obj.content === 'string') return obj.content;
          if (typeof obj.value === 'string') return obj.value;
          if (typeof obj.utterance === 'string') return obj.utterance;
        }
        return '';
      })
      .filter((s) => s.length > 0)
      .join('\n');
  }

  if (typeof value === 'object') {
    const obj = value as JsonRecord;
    if (Array.isArray(obj.parts)) return extractTextContent(obj.parts);
    if (typeof obj.text === 'string') return obj.text;
    if (typeof obj.content === 'string') return obj.content;
    if (typeof obj.value === 'string') return obj.value;
    if (typeof obj.utterance === 'string') return obj.utterance;
    return JSON.stringify(obj);
  }

  return '';
}

function pickString(record: JsonRecord, keys: string[]): string | undefined {
  for (const key of keys) {
    const val = record[key];
    if (typeof val === 'string' && val.trim().length > 0) {
      return val.trim();
    }
    if (typeof val === 'number' && Number.isFinite(val)) {
      return String(val);
    }
  }
  return undefined;
}

function pickNumber(record: JsonRecord, keys: string[]): number | undefined {
  for (const key of keys) {
    const val = record[key];
    if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
      return Math.round(val);
    }
    if (typeof val === 'string' && val.trim() !== '') {
      const parsed = Number(val.trim());
      if (Number.isFinite(parsed) && parsed >= 0) {
        return Math.round(parsed);
      }
    }
  }
  return undefined;
}

interface ExpandContext {
  conversationId?: string;
  model?: string;
  userId?: string;
  timestamp?: Date;
  sourceLine?: number;
}

function findTurnArray(record: JsonRecord): { key: string; items: unknown[] } | undefined {
  for (const key of TURN_ARRAY_KEYS) {
    const value = record[key];
    if (Array.isArray(value)) {
      return { key, items: value };
    }
  }
  return undefined;
}

/**
 * Supports Hugging Face columnar turn objects like MultiWOZ:
 * { turns: { speaker: [0, 1, 0, 1], utterance: ["hi", "hello", ...] } }
 */
function findColumnarTurns(
  record: JsonRecord,
): Array<{ role: MessageRole; content: string }> | undefined {
  for (const key of TURN_ARRAY_KEYS) {
    const val = record[key];
    if (!val || typeof val !== 'object' || Array.isArray(val)) continue;
    const obj = val as JsonRecord;
    const textCol =
      (Array.isArray(obj.utterance) && obj.utterance) ||
      (Array.isArray(obj.text) && obj.text) ||
      (Array.isArray(obj.content) && obj.content) ||
      (Array.isArray(obj.value) && obj.value) ||
      (Array.isArray(obj.message) && obj.message);

    if (!textCol || textCol.length === 0) continue;

    const roleCol =
      (Array.isArray(obj.speaker) && obj.speaker) ||
      (Array.isArray(obj.role) && obj.role) ||
      (Array.isArray(obj.from) && obj.from) ||
      (Array.isArray(obj.sender) && obj.sender);

    const result: Array<{ role: MessageRole; content: string }> = [];
    for (let i = 0; i < textCol.length; i++) {
      const text = extractTextContent(textCol[i]).trim();
      if (!text) continue;
      const role =
        (roleCol ? normalizeRole(roleCol[i]) : undefined) ??
        (i % 2 === 0 ? 'user' : 'assistant');
      result.push({ role, content: text });
    }
    if (result.length > 0) return result;
  }
  return undefined;
}

function isMultiTurnContainer(value: unknown): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const rec = value as JsonRecord;
  return (
    findTurnArray(rec) !== undefined ||
    findColumnarTurns(rec) !== undefined ||
    (rec.mapping !== undefined &&
      typeof rec.mapping === 'object' &&
      rec.mapping !== null &&
      !Array.isArray(rec.mapping)) ||
    Array.isArray(rec.conversation_a) ||
    Array.isArray(rec.conversation_b)
  );
}

function createConversationIdGenerator() {
  let seq = 0;
  const used = new Set<string>();
  return (sourceLine?: number): string => {
    seq += 1;
    const base =
      sourceLine !== undefined
        ? `conv-line-${sourceLine}`
        : `conv-${String(seq).padStart(3, '0')}`;
    if (!used.has(base)) {
      used.add(base);
      return base;
    }
    let suffix = 2;
    while (used.has(`${base}-${suffix}`)) {
      suffix += 1;
    }
    const unique = `${base}-${suffix}`;
    used.add(unique);
    return unique;
  };
}

function isSpeakerPairObject(record: JsonRecord): boolean {
  const hasExplicitSingleMsgField =
    record.role !== undefined ||
    record.from !== undefined ||
    record.sender !== undefined ||
    record.author !== undefined ||
    record.speaker !== undefined ||
    record.content !== undefined ||
    record.value !== undefined ||
    record.utterance !== undefined;

  if (hasExplicitSingleMsgField) return false;

  const hasHumanSide =
    typeof record.human === 'string' || typeof record.user === 'string';
  const hasAssistantSide =
    typeof record.gpt === 'string' ||
    typeof record.assistant === 'string' ||
    typeof record.bot === 'string' ||
    typeof record.model === 'string';

  return (
    typeof record.human === 'string' ||
    typeof record.gpt === 'string' ||
    (hasHumanSide && hasAssistantSide)
  );
}

// Parses inline formatted chat transcripts found inside JSONL strings, e.g.:
// Anthropic HH-RLHF ("\n\nHuman: ...\n\nAssistant: ..."),
// ChatML / Zephyr ("<|user|>\n...\n<|assistant|>\n..."),
// or Markdown role headings ("### Human:\n...\n### Assistant:\n...").
const INLINE_TRANSCRIPT_SPLIT_RE =
  /(?:^|\r?\n)\s*(?:(?:#{1,4}\s*)?(Human|User|Assistant|Bot|System|Instruction|Response)\s*:\s*|<\|(system|user|assistant|human|bot|im_start)\|>)/gi;

function parseInlineTranscriptString(
  rawText: string,
  context: ExpandContext,
  nextIndex: () => number,
): RawMessage[] | null {
  const matches = [...rawText.matchAll(INLINE_TRANSCRIPT_SPLIT_RE)];
  if (matches.length < 2) return null;

  const result: RawMessage[] = [];
  for (let i = 0; i < matches.length; i++) {
    const match = matches[i];
    const startIdx = (match.index ?? 0) + match[0].length;
    const endIdx = i + 1 < matches.length ? (matches[i + 1].index ?? rawText.length) : rawText.length;

    let roleToken = match[1] ?? match[2] ?? '';
    let body = rawText.slice(startIdx, endIdx);

    // Handle ChatML <|im_start|>role\ncontent<|im_end|>
    if (roleToken.toLowerCase() === 'im_start') {
      const nlIdx = body.indexOf('\n');
      if (nlIdx === -1) continue;
      roleToken = body.slice(0, nlIdx).trim();
      body = body.slice(nlIdx + 1);
    }

    body = body.replace(/<\|(?:im_end|endoftext|end|eot_id)\|>/g, '').trim();
    const role = normalizeRole(roleToken);
    if (!role || !body) continue;

    const idx = nextIndex();
    result.push({
      id: `msg-${idx + 1}`,
      index: idx,
      timestamp: context.timestamp,
      conversationId: context.conversationId,
      userId: context.userId,
      model: context.model,
      role,
      content: body,
      sourceLine: context.sourceLine,
    });
  }

  return result.length >= 2 ? result : null;
}

/**
 * Parses OpenAI ChatGPT official export `mapping` tree into a linear conversation.
 */
function expandChatGptMapping(
  record: JsonRecord,
  context: ExpandContext,
  nextIndex: () => number,
  nextConvId: (sourceLine?: number) => string,
): RawMessage[] {
  const mapping = record.mapping as Record<string, unknown>;
  const convId =
    context.conversationId ??
    pickString(record, ['conversation_id', 'id', 'uuid']) ??
    nextConvId(context.sourceLine);

  const nodeEntries = Object.values(mapping).filter(
    (v): v is JsonRecord => Boolean(v && typeof v === 'object' && !Array.isArray(v)),
  );
  if (nodeEntries.length === 0) return [];

  // Reconstruct active branch by walking backward from current_node if available
  const orderedNodes: JsonRecord[] = [];
  const currentNodeId = pickString(record, ['current_node']);
  if (currentNodeId && mapping[currentNodeId] && typeof mapping[currentNodeId] === 'object') {
    const visited = new Set<string>();
    let cursorId: string | undefined = currentNodeId;
    while (cursorId && !visited.has(cursorId)) {
      visited.add(cursorId);
      const node = mapping[cursorId] as JsonRecord | undefined;
      if (!node || typeof node !== 'object') break;
      orderedNodes.push(node);
      cursorId = typeof node.parent === 'string' ? node.parent : undefined;
    }
    orderedNodes.reverse();
  } else {
    // Fallback: BFS from root node(s) where parent is null/missing
    const roots = nodeEntries.filter((n) => !n.parent);
    const queue = [...(roots.length > 0 ? roots : nodeEntries)];
    const visited = new Set<string>();
    while (queue.length > 0) {
      const node = queue.shift()!;
      const id = typeof node.id === 'string' ? node.id : '';
      if (id && visited.has(id)) continue;
      if (id) visited.add(id);
      orderedNodes.push(node);
      if (Array.isArray(node.children)) {
        for (const childId of node.children) {
          if (typeof childId === 'string' && mapping[childId] && typeof mapping[childId] === 'object') {
            queue.push(mapping[childId] as JsonRecord);
          }
        }
      }
    }
  }

  const messages: RawMessage[] = [];
  for (const node of orderedNodes) {
    const msgObj = node.message;
    if (!msgObj || typeof msgObj !== 'object' || Array.isArray(msgObj)) continue;
    const msg = msgObj as JsonRecord;
    const role = normalizeRole(msg.author ?? msg.role);
    const content = extractTextContent(msg.content).trim();
    if (!role || !content) continue;

    const meta =
      msg.metadata && typeof msg.metadata === 'object' && !Array.isArray(msg.metadata)
        ? (msg.metadata as JsonRecord)
        : undefined;
    const model =
      (meta ? pickString(meta, ['model_slug', 'default_model_slug', 'model']) : undefined) ??
      context.model;
    const timestamp =
      parseTimestamp(msg.create_time ?? msg.update_time) ?? context.timestamp;
    const idx = nextIndex();
    messages.push({
      id: pickString(msg, ['id']) ?? `msg-${idx + 1}`,
      index: idx,
      timestamp,
      conversationId: convId,
      userId: context.userId,
      model,
      role,
      content,
      sourceLine: context.sourceLine,
    });
  }

  return messages;
}

function isStringPairTupleArray(items: unknown[]): items is Array<[string, string]> {
  return (
    items.length > 0 &&
    items.every(
      (item) =>
        Array.isArray(item) &&
        item.length === 2 &&
        typeof item[0] === 'string' &&
        typeof item[1] === 'string',
    )
  );
}

function expandTurnArray(
  items: unknown[],
  context: ExpandContext,
  nextIndex: () => number,
  nextConvId: (sourceLine?: number) => string,
  warnings: WarningCollector,
): RawMessage[] {
  const result: RawMessage[] = [];

  // Gradio / LangChain history format: [["user turn 1", "bot turn 1"], ["user turn 2", "bot turn 2"]]
  if (isStringPairTupleArray(items)) {
    for (const [userText, assistantText] of items) {
      const u = userText.trim();
      const a = assistantText.trim();
      if (u) {
        const idx = nextIndex();
        result.push({
          id: `msg-${idx + 1}`,
          index: idx,
          timestamp: context.timestamp,
          conversationId: context.conversationId,
          userId: context.userId,
          model: context.model,
          role: 'user',
          content: u,
          sourceLine: context.sourceLine,
        });
      }
      if (a) {
        const idx = nextIndex();
        result.push({
          id: `msg-${idx + 1}`,
          index: idx,
          timestamp: context.timestamp,
          conversationId: context.conversationId,
          userId: context.userId,
          model: context.model,
          role: 'assistant',
          content: a,
          sourceLine: context.sourceLine,
        });
      }
    }
    return result;
  }

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (typeof item === 'string') {
      const content = item.trim();
      if (!content) continue;
      const idx = nextIndex();
      result.push({
        id: `msg-${idx + 1}`,
        index: idx,
        timestamp: context.timestamp,
        conversationId: context.conversationId,
        userId: context.userId,
        model: context.model,
        role: i % 2 === 0 ? 'user' : 'assistant',
        content,
        sourceLine: context.sourceLine,
      });
    } else if (Array.isArray(item)) {
      const nestedId = nextConvId();
      result.push(
        ...expandTurnArray(
          item,
          { ...context, conversationId: nestedId },
          nextIndex,
          nextConvId,
          warnings,
        ),
      );
    } else if (item && typeof item === 'object') {
      result.push(
        ...expandJsonRecord(
          item as JsonRecord,
          context,
          nextIndex,
          nextConvId,
          warnings,
        ),
      );
    } else if (item !== null && item !== undefined) {
      const loc = context.sourceLine ? ` (line ${context.sourceLine})` : '';
      warnings.push(`Skipped unsupported turn entry${loc}.`);
    }
  }

  return result;
}

function firstTurnIsSystem(items: unknown[]): boolean {
  const first = items[0];
  if (!first || typeof first !== 'object' || Array.isArray(first)) return false;
  const rec = first as JsonRecord;
  return (
    normalizeRole(
      rec.role ?? rec.from ?? rec.sender ?? rec.author ?? rec.speaker ?? rec.type,
    ) === 'system'
  );
}

function expandJsonRecord(
  record: JsonRecord,
  context: ExpandContext,
  nextIndex: () => number,
  nextConvId: (sourceLine?: number) => string,
  warnings: WarningCollector,
): RawMessage[] {
  // Hugging Face Dataset Viewer API row wrapper: { row_idx: 0, row: { ... } }
  if (
    record.row &&
    typeof record.row === 'object' &&
    !Array.isArray(record.row) &&
    record.role === undefined &&
    record.content === undefined
  ) {
    return expandJsonRecord(
      record.row as JsonRecord,
      context,
      nextIndex,
      nextConvId,
      warnings,
    );
  }

  const speakerPair = isSpeakerPairObject(record);

  const conversationId =
    pickString(record, [
      'conversation_id',
      'conversationId',
      'session_id',
      'sessionId',
      'thread_id',
      'threadId',
      'chat_id',
      'chatId',
      'conversation_hash',
      'message_tree_id',
      'prompt_id',
      'question_id',
      'dialog_id',
      'dialogue_id',
    ]) ?? context.conversationId;

  const model =
    (!speakerPair
      ? pickString(record, ['model', 'model_name', 'modelName', 'engine', 'model_slug'])
      : undefined) ?? context.model;

  const userId =
    pickString(
      record,
      speakerPair
        ? ['user_id', 'userId', 'account_id', 'accountId']
        : ['user_id', 'userId', 'user', 'account_id', 'accountId'],
    ) ?? context.userId;

  const timestamp =
    parseTimestamp(
      record.timestamp ??
        record.created_at ??
        record.createdAt ??
        record.time ??
        record.ts ??
        record.date ??
        record.create_time,
    ) ?? context.timestamp;

  // OpenAI ChatGPT official export (`mapping` tree)
  if (
    record.mapping &&
    typeof record.mapping === 'object' &&
    !Array.isArray(record.mapping)
  ) {
    return expandChatGptMapping(
      record,
      { conversationId, model, userId, timestamp, sourceLine: context.sourceLine },
      nextIndex,
      nextConvId,
    );
  }

  // LMSYS Chatbot Arena pairwise schema (`conversation_a` + `conversation_b`)
  if (Array.isArray(record.conversation_a) || Array.isArray(record.conversation_b)) {
    const baseId =
      conversationId ??
      pickString(record, ['id', 'uuid']) ??
      nextConvId(context.sourceLine);
    const result: RawMessage[] = [];
    if (Array.isArray(record.conversation_a)) {
      result.push(
        ...expandTurnArray(
          record.conversation_a,
          {
            conversationId: `${baseId}-a`,
            model: pickString(record, ['model_a']) ?? model,
            userId,
            timestamp,
            sourceLine: context.sourceLine,
          },
          nextIndex,
          nextConvId,
          warnings,
        ),
      );
    }
    if (Array.isArray(record.conversation_b)) {
      result.push(
        ...expandTurnArray(
          record.conversation_b,
          {
            conversationId: `${baseId}-b`,
            model: pickString(record, ['model_b']) ?? model,
            userId,
            timestamp,
            sourceLine: context.sourceLine,
          },
          nextIndex,
          nextConvId,
          warnings,
        ),
      );
    }
    return result;
  }

  // Multi-turn conversation container:
  // Supports ShareGPT (`conversations` with `from`/`value`), LMSYS/WildChat (`conversation`),
  // Claude (`chat_messages`), and Hugging Face schemas (`messages`, `dialog`, `dialogue`,
  // `utterances`, `turns`, `history`, `chosen` of objects, [u,a] pairs, or alternating strings).
  const turnArray = findTurnArray(record);
  if (turnArray) {
    // Wrapper object containing multiple separate conversations:
    // e.g. { conversations: [{ id: "c1", messages: [...] }, ...] }
    if (
      turnArray.key === 'conversations' &&
      turnArray.items.length > 0 &&
      turnArray.items.every((item) => isMultiTurnContainer(item) || Array.isArray(item)) &&
      !isStringPairTupleArray(turnArray.items)
    ) {
      const result: RawMessage[] = [];
      for (const item of turnArray.items) {
        if (Array.isArray(item)) {
          result.push(
            ...expandTurnArray(
              item,
              {
                conversationId: nextConvId(),
                model,
                userId,
                timestamp,
                sourceLine: context.sourceLine,
              },
              nextIndex,
              nextConvId,
              warnings,
            ),
          );
        } else if (item && typeof item === 'object') {
          result.push(
            ...expandJsonRecord(
              item as JsonRecord,
              {
                model,
                userId,
                timestamp,
                sourceLine: context.sourceLine,
              },
              nextIndex,
              nextConvId,
              warnings,
            ),
          );
        }
      }
      return result;
    }

    const nestedConvId =
      conversationId ??
      pickString(record, ['id', 'uuid']) ??
      nextConvId(context.sourceLine);

    const result: RawMessage[] = [];

    if (
      (record.system !== undefined || record.system_prompt !== undefined) &&
      !firstTurnIsSystem(turnArray.items)
    ) {
      const sysContent = extractTextContent(record.system ?? record.system_prompt).trim();
      if (sysContent) {
        const idx = nextIndex();
        result.push({
          id: `msg-${idx + 1}`,
          index: idx,
          timestamp,
          conversationId: nestedConvId,
          userId,
          model,
          role: 'system',
          content: sysContent,
          sourceLine: context.sourceLine,
        });
      }
    }

    result.push(
      ...expandTurnArray(
        turnArray.items,
        {
          conversationId: nestedConvId,
          model,
          userId,
          timestamp,
          sourceLine: context.sourceLine,
        },
        nextIndex,
        nextConvId,
        warnings,
      ),
    );
    return result;
  }

  // Columnar turn object (e.g. MultiWOZ `{ turns: { speaker: [0,1], utterance: ["...", "..."] } }`)
  const columnarTurns = findColumnarTurns(record);
  if (columnarTurns) {
    const nestedConvId =
      conversationId ??
      pickString(record, ['id', 'uuid']) ??
      nextConvId(context.sourceLine);
    return columnarTurns.map((turn) => {
      const idx = nextIndex();
      return {
        id: `msg-${idx + 1}`,
        index: idx,
        timestamp,
        conversationId: nestedConvId,
        userId,
        model,
        role: turn.role,
        content: turn.content,
        sourceLine: context.sourceLine,
      };
    });
  }

  // Inline transcript string inside JSON/JSONL (e.g. Anthropic HH-RLHF `chosen: "\n\nHuman: ...\n\nAssistant: ..."`
  // or `{ text: "### Human:\n...\n### Assistant:\n..." }`)
  if (
    record.role === undefined &&
    record.from === undefined &&
    record.sender === undefined &&
    record.speaker === undefined
  ) {
    const transcriptCandidate =
      (typeof record.chosen === 'string' && record.chosen) ||
      (typeof record.conversation === 'string' && record.conversation) ||
      (typeof record.transcript === 'string' && record.transcript) ||
      (typeof record.text === 'string' && record.text) ||
      undefined;

    if (transcriptCandidate) {
      const convId =
        conversationId ??
        pickString(record, ['id', 'uuid']) ??
        nextConvId(context.sourceLine);
      const parsedTranscript = parseInlineTranscriptString(
        transcriptCandidate,
        {
          conversationId: convId,
          model,
          userId,
          timestamp,
          sourceLine: context.sourceLine,
        },
        nextIndex,
      );
      if (parsedTranscript) {
        return parsedTranscript;
      }
    }
  }

  // Exchange pair / instruction shapes:
  // { prompt, response }, { instruction, input?, output }, { instruction, context?, response },
  // { question, answer }, { query, response/answer }, { human, gpt }, { user, assistant }
  const hasInstruction =
    typeof record.instruction === 'string' && record.instruction.trim().length > 0;
  const hasPrompt =
    record.prompt !== undefined ||
    record.input !== undefined ||
    record.request !== undefined ||
    hasInstruction ||
    record.question !== undefined ||
    record.query !== undefined ||
    (speakerPair && (record.human !== undefined || record.user !== undefined));
  const hasResponse =
    record.response !== undefined ||
    record.completion !== undefined ||
    record.output !== undefined ||
    record.reply !== undefined ||
    record.answer !== undefined ||
    typeof record.chosen === 'string' ||
    (speakerPair &&
      (record.gpt !== undefined ||
        record.assistant !== undefined ||
        record.bot !== undefined ||
        record.model !== undefined));

  if (
    (hasPrompt || hasResponse) &&
    record.role === undefined &&
    record.from === undefined &&
    record.sender === undefined
  ) {
    const result: RawMessage[] = [];
    const baseId = pickString(record, ['id', 'exchange_id', 'request_id']);

    if (record.system !== undefined || record.system_prompt !== undefined) {
      const sysContent = extractTextContent(record.system ?? record.system_prompt).trim();
      if (sysContent) {
        const idx = nextIndex();
        result.push({
          id: baseId ? `${baseId}-sys` : `msg-${idx + 1}`,
          index: idx,
          timestamp,
          conversationId,
          userId,
          model,
          role: 'system',
          content: sysContent,
          sourceLine: context.sourceLine,
        });
      }
    }

    if (hasPrompt) {
      let promptContent = '';
      if (hasInstruction) {
        const instr = (record.instruction as string).trim();
        const extra = extractTextContent(record.input ?? record.context).trim();
        promptContent = extra ? `${instr}\n\n${extra}` : instr;
      } else {
        promptContent = extractTextContent(
          record.prompt ??
            record.question ??
            record.query ??
            record.input ??
            record.request ??
            (speakerPair ? record.human ?? record.user : undefined),
        ).trim();
      }

      if (promptContent) {
        const idx = nextIndex();
        result.push({
          id: baseId ? `${baseId}-user` : `msg-${idx + 1}`,
          index: idx,
          timestamp,
          conversationId,
          userId,
          model,
          role: 'user',
          content: promptContent,
          reportedTokens: pickNumber(record, [
            'prompt_tokens',
            'input_tokens',
            'promptTokens',
            'inputTokens',
          ]),
          sourceLine: context.sourceLine,
        });
      }
    }

    if (hasResponse) {
      const responseContent = extractTextContent(
        record.response ??
          record.completion ??
          record.output ??
          record.reply ??
          record.answer ??
          (typeof record.chosen === 'string' ? record.chosen : undefined) ??
          (speakerPair
            ? record.gpt ?? record.assistant ?? record.bot ?? record.model
            : undefined),
      ).trim();
      if (responseContent) {
        const idx = nextIndex();
        const responseTimestamp =
          parseTimestamp(record.response_timestamp ?? record.completed_at) ??
          (timestamp ? new Date(timestamp.getTime() + 1000) : undefined);
        result.push({
          id: baseId ? `${baseId}-assistant` : `msg-${idx + 1}`,
          index: idx,
          timestamp: responseTimestamp,
          conversationId,
          userId,
          model,
          role: 'assistant',
          content: responseContent,
          reportedTokens: pickNumber(record, [
            'completion_tokens',
            'output_tokens',
            'response_tokens',
            'completionTokens',
            'outputTokens',
          ]),
          sourceLine: context.sourceLine,
        });
      }
    }

    return result;
  }

  // Standard single-message shape: { role/from/speaker, content/value/utterance/text }
  const role = normalizeRole(
    record.role ??
      record.from ??
      record.sender ??
      record.author ??
      record.speaker ??
      record.participant ??
      record.type,
  );
  const content = extractTextContent(
    record.content ??
      record.value ??
      record.utterance ??
      record.message ??
      record.text ??
      record.body,
  ).trim();

  if (!role) {
    const loc = context.sourceLine ? ` (line ${context.sourceLine})` : '';
    warnings.push(`Skipped record with unrecognized or missing role${loc}.`);
    return [];
  }

  if (!content) {
    const loc = context.sourceLine ? ` (line ${context.sourceLine})` : '';
    warnings.push(`Skipped empty ${role} message${loc}.`);
    return [];
  }

  const idx = nextIndex();
  const id = pickString(record, ['id', 'message_id', 'messageId']) ?? `msg-${idx + 1}`;
  const reportedTokens = pickNumber(record, [
    'tokens',
    'token_count',
    'tokenCount',
    'reported_tokens',
    role === 'assistant' ? 'output_tokens' : 'input_tokens',
    role === 'assistant' ? 'completion_tokens' : 'prompt_tokens',
  ]);

  return [
    {
      id,
      index: idx,
      timestamp,
      conversationId,
      userId,
      model,
      role,
      content,
      reportedTokens,
      sourceLine: context.sourceLine,
    },
  ];
}

function parseJsonLines(rawContent: string): ParseResult {
  const warnings = new WarningCollector();
  const messages: RawMessage[] = [];
  let counter = 0;
  const nextIndex = () => counter++;
  const nextConvId = createConversationIdGenerator();

  const lines = rawContent.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line.startsWith('//') || line.startsWith('#')) continue;

    try {
      const parsed: unknown = JSON.parse(line);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        messages.push(
          ...expandJsonRecord(
            parsed as JsonRecord,
            { sourceLine: i + 1 },
            nextIndex,
            nextConvId,
            warnings,
          ),
        );
      } else if (Array.isArray(parsed)) {
        messages.push(
          ...expandTurnArray(
            parsed,
            { conversationId: nextConvId(i + 1), sourceLine: i + 1 },
            nextIndex,
            nextConvId,
            warnings,
          ),
        );
      } else {
        warnings.push(`Skipped non-object JSON value on line ${i + 1}.`);
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'invalid JSON';
      warnings.push(`Skipped malformed JSON on line ${i + 1}: ${msg}`);
    }
  }

  return { format: 'jsonl', messages, warnings: warnings.toArray() };
}

function parseJsonLinesWithFallback(
  rawContent: string,
  forced: boolean,
): ParseResult {
  const result = parseJsonLines(rawContent);
  // If a .jsonl file actually contains a pretty-printed multi-line JSON array or object,
  // seamlessly parse it as a JSON document instead of failing every line.
  if (!forced && result.messages.length === 0) {
    const trimmed = rawContent.trim();
    if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
      try {
        JSON.parse(trimmed);
        return parseJsonDocument(trimmed);
      } catch {
        // Keep original JSONL result & warnings
      }
    }
  }
  return result;
}

function parseJsonDocument(rawContent: string): ParseResult {
  const warnings = new WarningCollector();
  const messages: RawMessage[] = [];
  let counter = 0;
  const nextIndex = () => counter++;
  const nextConvId = createConversationIdGenerator();

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawContent);
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'invalid JSON';
    throw new Error(`Failed to parse JSON input: ${msg}`);
  }

  const processArray = (items: unknown[], ctx: ExpandContext = {}) => {
    // Handle top-level array of alternating strings as a single conversation
    if (items.length > 0 && items.every((item) => typeof item === 'string')) {
      messages.push(
        ...expandTurnArray(
          items,
          { ...ctx, conversationId: ctx.conversationId ?? nextConvId() },
          nextIndex,
          nextConvId,
          warnings,
        ),
      );
      return;
    }

    for (const item of items) {
      if (Array.isArray(item)) {
        messages.push(
          ...expandTurnArray(
            item,
            { ...ctx, conversationId: nextConvId() },
            nextIndex,
            nextConvId,
            warnings,
          ),
        );
      } else if (item && typeof item === 'object') {
        messages.push(
          ...expandJsonRecord(
            item as JsonRecord,
            ctx,
            nextIndex,
            nextConvId,
            warnings,
          ),
        );
      }
    }
  };

  if (Array.isArray(parsed)) {
    processArray(parsed);
  } else if (parsed && typeof parsed === 'object') {
    const root = parsed as JsonRecord;
    const defaultModel = pickString(root, ['model', 'default_model']);
    const defaultConv = pickString(root, ['conversation_id', 'id']);

    if (Array.isArray(root.exchanges)) {
      processArray(root.exchanges, { conversationId: defaultConv, model: defaultModel });
    } else if (Array.isArray(root.logs)) {
      processArray(root.logs, { conversationId: defaultConv, model: defaultModel });
    } else if (Array.isArray(root.records)) {
      processArray(root.records, { conversationId: defaultConv, model: defaultModel });
    } else if (Array.isArray(root.rows)) {
      processArray(root.rows, { model: defaultModel });
    } else if (Array.isArray(root.data)) {
      processArray(root.data, { model: defaultModel });
    } else {
      messages.push(
        ...expandJsonRecord(root, {}, nextIndex, nextConvId, warnings),
      );
    }
  }

  return { format: 'json', messages, warnings: warnings.toArray() };
}

function parseJsonDocumentWithFallback(
  rawContent: string,
  forced: boolean,
): ParseResult {
  try {
    return parseJsonDocument(rawContent);
  } catch (err) {
    // Many real Hugging Face / ShareGPT datasets use a `.json` extension for JSONL files.
    if (!forced) {
      const jsonlAttempt = parseJsonLines(rawContent);
      if (jsonlAttempt.messages.length > 0) {
        return jsonlAttempt;
      }
    }
    throw err;
  }
}

function parseCsvRows(rawContent: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < rawContent.length; i++) {
    const ch = rawContent[i];
    const next = rawContent[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentField += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentField += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      currentRow.push(currentField);
      currentField = '';
    } else if (ch === '\r' && next === '\n') {
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    rows.push(currentRow);
  }

  return rows.filter((row) => row.some((cell) => cell.trim().length > 0));
}

function tryParseEmbeddedJsonCell(header: string, rawCell: string): unknown {
  if (!TURN_ARRAY_KEY_SET.has(header) && header !== 'conversation_a' && header !== 'conversation_b') {
    return rawCell;
  }
  const trimmed = rawCell.trim();
  if (
    (trimmed.startsWith('[') && trimmed.endsWith(']')) ||
    (trimmed.startsWith('{') && trimmed.endsWith('}'))
  ) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return rawCell;
    }
  }
  return rawCell;
}

function parseDelimited(
  rawContent: string,
  delimiter: string,
  format: 'csv' | 'tsv',
): ParseResult {
  const warnings = new WarningCollector();
  const messages: RawMessage[] = [];
  let counter = 0;
  const nextIndex = () => counter++;
  const nextConvId = createConversationIdGenerator();

  const rows = parseCsvRows(rawContent, delimiter);
  if (rows.length < 2) {
    warnings.push(`${format.toUpperCase()} input contained no data rows.`);
    return { format, messages, warnings: warnings.toArray() };
  }

  const headers = rows[0].map((h) => h.trim().toLowerCase().replace(/\s+/g, '_'));

  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    const record: JsonRecord = {};
    for (let c = 0; c < headers.length; c++) {
      const header = headers[c];
      if (!header) continue;
      record[header] = tryParseEmbeddedJsonCell(header, row[c] ?? '');
    }
    messages.push(
      ...expandJsonRecord(record, { sourceLine: r + 1 }, nextIndex, nextConvId, warnings),
    );
  }

  return { format, messages, warnings: warnings.toArray() };
}

const DELIMITER_LINE_RE = /^\s*(?:[-=*]{3,})(?:\s*conversation\b.*?)?(?:[-=*]{3,})?\s*$/i;

// Matches: [2026-03-10T09:15:00Z] [gpt-4o] [conv-1] USER: text
const BRACKETED_LOG_RE =
  /^\s*\[([^\]]+)\]\s*(?:\[([^\]]+)\]\s*)?(?:\[([^\]]+)\]\s*)?(system|developer|user|human|assistant|ai|bot|model|chatgpt|claude|gemini|tool)\s*:\s*(.*)$/i;

// Matches: 2026-03-10 09:15:00 | conv-1 | gpt-4o | user: text
const PIPE_LOG_RE =
  /^\s*(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?Z?)\s*\|\s*(?:([^|]+)\|\s*)?(?:([^|]+)\|\s*)?(system|developer|user|human|assistant|ai|bot|model|chatgpt|claude|gemini|tool)\s*:\s*(.*)$/i;

// Matches: User: text  or  ASSISTANT (gpt-4o): text
const SIMPLE_SPEAKER_RE =
  /^\s*(system|developer|user|human|assistant|ai|bot|model|chatgpt|claude|gemini|tool)(?:\s*\(([^)]+)\))?\s*:\s*(.*)$/i;

function classifyMetadataBracket(
  token: string,
): { conversationId?: string; model?: string } {
  const trimmed = token.trim();
  if (!trimmed) return {};
  if (/^(conv|session|thread|chat)[-_:#]?/i.test(trimmed)) {
    return { conversationId: trimmed };
  }
  if (/(gpt|claude|gemini|llama|deepseek|mistral|o1|o3|sonnet|opus|haiku|flash)/i.test(trimmed)) {
    return { model: trimmed };
  }
  return { conversationId: trimmed };
}

function parsePlainTextLog(rawContent: string): ParseResult {
  const warnings = new WarningCollector();
  const messages: RawMessage[] = [];
  const lines = rawContent.split(/\r?\n/);

  let pendingDelimiter = false;
  let inCodeFence = false;
  let current: {
    timestamp?: Date;
    conversationId?: string;
    model?: string;
    role: MessageRole;
    contentLines: string[];
    sourceLine: number;
    precededByDelimiter: boolean;
  } | null = null;

  const flush = () => {
    if (!current) return;
    const content = current.contentLines.join('\n').trim();
    if (content.length > 0) {
      const idx = messages.length;
      messages.push({
        id: `msg-${idx + 1}`,
        index: idx,
        timestamp: current.timestamp,
        conversationId: current.conversationId,
        model: current.model,
        role: current.role,
        content,
        sourceLine: current.sourceLine,
        precededByDelimiter: current.precededByDelimiter,
      });
    }
    current = null;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (/^\s*```/.test(line)) {
      inCodeFence = !inCodeFence;
      if (current) {
        current.contentLines.push(line);
      }
      continue;
    }

    if (!inCodeFence && DELIMITER_LINE_RE.test(line)) {
      flush();
      pendingDelimiter = true;
      continue;
    }

    if (!inCodeFence) {
      const bracketMatch = BRACKETED_LOG_RE.exec(line);
      if (bracketMatch) {
        const role = normalizeRole(bracketMatch[4]);
        if (role) {
          flush();
          const timestamp = parseTimestamp(bracketMatch[1]);
          let conversationId: string | undefined;
          let model: string | undefined;

          for (const meta of [bracketMatch[2], bracketMatch[3]]) {
            if (!meta) continue;
            const parsedMeta = classifyMetadataBracket(meta);
            if (parsedMeta.model && !model) model = parsedMeta.model;
            else if (parsedMeta.conversationId && !conversationId) {
              conversationId = parsedMeta.conversationId;
            }
          }

          current = {
            timestamp,
            conversationId,
            model,
            role,
            contentLines: [bracketMatch[5]],
            sourceLine: i + 1,
            precededByDelimiter: pendingDelimiter,
          };
          pendingDelimiter = false;
          continue;
        }
      }

      const pipeMatch = PIPE_LOG_RE.exec(line);
      if (pipeMatch) {
        const role = normalizeRole(pipeMatch[4]);
        if (role) {
          flush();
          const timestamp = parseTimestamp(pipeMatch[1]);
          let conversationId: string | undefined;
          let model: string | undefined;

          for (const meta of [pipeMatch[2], pipeMatch[3]]) {
            if (!meta) continue;
            const parsedMeta = classifyMetadataBracket(meta);
            if (parsedMeta.model && !model) model = parsedMeta.model;
            else if (parsedMeta.conversationId && !conversationId) {
              conversationId = parsedMeta.conversationId;
            }
          }

          current = {
            timestamp,
            conversationId,
            model,
            role,
            contentLines: [pipeMatch[5]],
            sourceLine: i + 1,
            precededByDelimiter: pendingDelimiter,
          };
          pendingDelimiter = false;
          continue;
        }
      }

      const simpleMatch = SIMPLE_SPEAKER_RE.exec(line);
      if (simpleMatch) {
        const role = normalizeRole(simpleMatch[1]);
        if (role) {
          flush();
          current = {
            model: simpleMatch[2]?.trim() || undefined,
            role,
            contentLines: [simpleMatch[3]],
            sourceLine: i + 1,
            precededByDelimiter: pendingDelimiter,
          };
          pendingDelimiter = false;
          continue;
        }
      }
    }

    if (current) {
      current.contentLines.push(line);
    } else if (line.trim().length > 0 && !line.trim().startsWith('#')) {
      warnings.push(`Ignored unmatched text before first speaker header on line ${i + 1}.`);
    }
  }

  flush();
  return { format: 'text', messages, warnings: warnings.toArray() };
}
