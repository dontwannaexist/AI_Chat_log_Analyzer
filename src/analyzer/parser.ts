import type { InputFormat, MessageRole, ParseResult, RawMessage } from './types.ts';

type JsonRecord = Record<string, unknown>;

function getFileExtension(filePath: string): string {
  const base = filePath.split(/[\\/]/).pop() ?? '';
  const dotIdx = base.lastIndexOf('.');
  if (dotIdx <= 0) return '';
  return base.slice(dotIdx).toLowerCase();
}

const ROLE_ALIASES: Record<string, MessageRole> = {
  user: 'user',
  human: 'user',
  prompt: 'user',
  question: 'user',
  client: 'user',
  customer: 'user',
  assistant: 'assistant',
  ai: 'assistant',
  bot: 'assistant',
  model: 'assistant',
  response: 'assistant',
  answer: 'assistant',
  chatgpt: 'assistant',
  gpt: 'assistant',
  claude: 'assistant',
  gemini: 'assistant',
  system: 'system',
  developer: 'system',
  tool: 'tool',
  function: 'tool',
};

export function detectInputFormat(filePath: string, rawContent: string): InputFormat {
  const ext = getFileExtension(filePath);
  if (ext === '.jsonl' || ext === '.ndjson') return 'jsonl';
  if (ext === '.json') return 'json';
  if (ext === '.csv') return 'csv';
  if (ext === '.tsv') return 'tsv';

  const trimmed = rawContent.trimStart();
  if (trimmed.startsWith('[')) {
    try {
      JSON.parse(trimmed);
      return 'json';
    } catch {
      // Bracketed timestamps like [2026-12-07T08:00:00Z] are plain-text logs, not JSON arrays.
    }
  }
  if (trimmed.startsWith('{')) {
    const lines = trimmed.split(/\r?\n/).filter((line) => line.trim().length > 0);
    if (lines.length > 1) {
      try {
        JSON.parse(lines[0]);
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
  if (/\t/.test(firstLine) && /(role|prompt|message|content)/i.test(firstLine)) {
    return 'tsv';
  }
  if (/,/.test(firstLine) && /(role|prompt|message|content|timestamp)/i.test(firstLine)) {
    return 'csv';
  }

  return 'text';
}

export function parseChatLog(
  rawContent: string,
  filePath: string,
  forcedFormat?: InputFormat,
): ParseResult {
  const format = forcedFormat ?? detectInputFormat(filePath, rawContent);

  switch (format) {
    case 'jsonl':
      return parseJsonLines(rawContent);
    case 'json':
      return parseJsonDocument(rawContent);
    case 'csv':
      return parseDelimited(rawContent, ',', 'csv');
    case 'tsv':
      return parseDelimited(rawContent, '\t', 'tsv');
    case 'text':
      return parsePlainTextLog(rawContent);
  }
}

function normalizeRole(raw: unknown): MessageRole | undefined {
  if (typeof raw !== 'string') return undefined;
  const cleaned = raw.trim().toLowerCase().replace(/[^a-z]/g, '');
  return ROLE_ALIASES[cleaned];
}

function parseTimestamp(raw: unknown): Date | undefined {
  if (raw === null || raw === undefined || raw === '') return undefined;

  if (raw instanceof Date) {
    return Number.isNaN(raw.getTime()) ? undefined : raw;
  }

  if (typeof raw === 'number' && Number.isFinite(raw)) {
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
      if (Number.isFinite(numeric)) {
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

function expandJsonRecord(
  record: JsonRecord,
  context: {
    conversationId?: string;
    model?: string;
    userId?: string;
    sourceLine?: number;
  },
  nextIndex: () => number,
  warnings: string[],
): RawMessage[] {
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
    ]) ?? context.conversationId;

  const model =
    pickString(record, ['model', 'model_name', 'modelName', 'engine']) ?? context.model;

  const userId =
    pickString(record, ['user_id', 'userId', 'user', 'account_id', 'accountId']) ??
    context.userId;

  const timestamp = parseTimestamp(
    record.timestamp ??
      record.created_at ??
      record.createdAt ??
      record.time ??
      record.ts ??
      record.date ??
      record.create_time,
  );

  // Nested conversation wrapper: { id, messages: [...] }
  if (Array.isArray(record.messages)) {
    const nestedConvId =
      conversationId ?? pickString(record, ['id', 'uuid', 'title']);
    const result: RawMessage[] = [];
    for (const item of record.messages) {
      if (item && typeof item === 'object') {
        result.push(
          ...expandJsonRecord(
            item as JsonRecord,
            {
              conversationId: nestedConvId,
              model,
              userId,
              sourceLine: context.sourceLine,
            },
            nextIndex,
            warnings,
          ),
        );
      }
    }
    return result;
  }

  // Exchange pair shape: { prompt, response, system? }
  const hasPrompt = record.prompt !== undefined || record.input !== undefined || record.request !== undefined;
  const hasResponse =
    record.response !== undefined ||
    record.completion !== undefined ||
    record.output !== undefined ||
    record.reply !== undefined;

  if (hasPrompt || hasResponse) {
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
      const promptContent = extractTextContent(
        record.prompt ?? record.input ?? record.request,
      ).trim();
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
        record.response ?? record.completion ?? record.output ?? record.reply,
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

  // Standard single-message shape: { role, content }
  const role = normalizeRole(
    record.role ?? record.sender ?? record.author ?? record.speaker ?? record.type,
  );
  const content = extractTextContent(
    record.content ?? record.message ?? record.text ?? record.body,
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
  const warnings: string[] = [];
  const messages: RawMessage[] = [];
  let counter = 0;
  const nextIndex = () => counter++;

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

  return { format: 'jsonl', messages, warnings };
}

function parseJsonDocument(rawContent: string): ParseResult {
  const warnings: string[] = [];
  const messages: RawMessage[] = [];
  let counter = 0;
  const nextIndex = () => counter++;

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawContent);
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'invalid JSON';
    throw new Error(`Failed to parse JSON input: ${msg}`);
  }

  const processArray = (items: unknown[], ctx: { conversationId?: string; model?: string; userId?: string } = {}) => {
    for (const item of items) {
      if (item && typeof item === 'object' && !Array.isArray(item)) {
        messages.push(...expandJsonRecord(item as JsonRecord, ctx, nextIndex, warnings));
      }
    }
  };

  if (Array.isArray(parsed)) {
    processArray(parsed);
  } else if (parsed && typeof parsed === 'object') {
    const root = parsed as JsonRecord;
    const defaultModel = pickString(root, ['model', 'default_model']);
    const defaultConv = pickString(root, ['conversation_id', 'id']);

    if (Array.isArray(root.conversations)) {
      processArray(root.conversations, { model: defaultModel });
    } else if (Array.isArray(root.messages)) {
      processArray(root.messages, { conversationId: defaultConv, model: defaultModel });
    } else if (Array.isArray(root.exchanges)) {
      processArray(root.exchanges, { conversationId: defaultConv, model: defaultModel });
    } else if (Array.isArray(root.logs)) {
      processArray(root.logs, { conversationId: defaultConv, model: defaultModel });
    } else if (Array.isArray(root.records)) {
      processArray(root.records, { conversationId: defaultConv, model: defaultModel });
    } else {
      messages.push(...expandJsonRecord(root, {}, nextIndex, warnings));
    }
  }

  return { format: 'json', messages, warnings };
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

function parseDelimited(
  rawContent: string,
  delimiter: string,
  format: 'csv' | 'tsv',
): ParseResult {
  const warnings: string[] = [];
  const messages: RawMessage[] = [];
  let counter = 0;
  const nextIndex = () => counter++;

  const rows = parseCsvRows(rawContent, delimiter);
  if (rows.length < 2) {
    warnings.push(`${format.toUpperCase()} input contained no data rows.`);
    return { format, messages, warnings };
  }

  const headers = rows[0].map((h) => h.trim().toLowerCase().replace(/\s+/g, '_'));

  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    const record: JsonRecord = {};
    for (let c = 0; c < headers.length; c++) {
      const header = headers[c];
      if (!header) continue;
      record[header] = row[c] ?? '';
    }
    messages.push(
      ...expandJsonRecord(record, { sourceLine: r + 1 }, nextIndex, warnings),
    );
  }

  return { format, messages, warnings };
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
  const warnings: string[] = [];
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
  return { format: 'text', messages, warnings };
}
