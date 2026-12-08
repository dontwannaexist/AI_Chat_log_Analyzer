import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { classifyPrompt } from '../classifier.ts';
import { parseChatLog } from '../parser.ts';
import { analyzeChatLog } from '../pipeline.ts';
import { resolveModelPricing } from '../pricing.ts';
import { renderReport } from '../reporter.ts';
import { segmentIntoConversations } from '../segmenter.ts';
import { estimateMessageTokens, estimateTextTokens } from '../tokenizer.ts';
import { runBatchCli } from '../../cli.ts';

test('parses JSONL with both message records and prompt/response exchange pairs', () => {
  const input = [
    JSON.stringify({
      timestamp: '2026-12-07T09:00:00Z',
      conversation_id: 'c1',
      model: 'gpt-4o',
      role: 'user',
      content: 'Write a SQL query to find duplicate emails.',
    }),
    JSON.stringify({
      timestamp: '2026-12-07T09:00:04Z',
      conversation_id: 'c1',
      model: 'gpt-4o',
      role: 'assistant',
      content: 'SELECT email, COUNT(*) FROM users GROUP BY email HAVING COUNT(*) > 1;',
    }),
    JSON.stringify({
      timestamp: '2026-12-07T10:00:00Z',
      conversation_id: 'c2',
      model: 'gpt-4o-mini',
      prompt: 'Translate "Good morning" into French.',
      response: 'Bonjour.',
    }),
    '{ malformed json line',
  ].join('\n');

  const parsed = parseChatLog(input, 'sample.jsonl');
  assert.equal(parsed.format, 'jsonl');
  assert.equal(parsed.messages.length, 4);
  assert.equal(parsed.warnings.length, 1);
  assert.equal(parsed.messages[2].role, 'user');
  assert.equal(parsed.messages[3].role, 'assistant');
});

test('parses CSV with quoted multiline content and prompt/response columns', () => {
  const csv = [
    'timestamp,conversation_id,model,prompt,response',
    '"2026-12-07T09:00:00Z","csv-1","gemini-2.5-flash","Summarize this:\nLine 1\nLine 2","Short summary."',
  ].join('\n');

  const parsed = parseChatLog(csv, 'export.csv');
  assert.equal(parsed.format, 'csv');
  assert.equal(parsed.messages.length, 2);
  assert.match(parsed.messages[0].content, /Line 1\nLine 2/);
  assert.equal(parsed.messages[1].content, 'Short summary.');
});

test('parses plain-text transcript logs with timestamps, code fences, and delimiters', () => {
  const log = [
    '[2026-12-07T08:00:00Z] [gpt-4o] USER: Fix this TypeError:',
    '```js',
    'User: not a header inside code fence',
    '```',
    '[2026-12-07T08:00:10Z] [gpt-4o] ASSISTANT: Check for null first.',
    '---',
    '[2026-12-07T08:02:00Z] [claude-3.5-sonnet] USER: Brainstorm 5 podcast names.',
    '[2026-12-07T08:02:15Z] [claude-3.5-sonnet] ASSISTANT: 1. Signal Drift',
  ].join('\n');

  const parsed = parseChatLog(log, 'chat.log');
  assert.equal(parsed.format, 'text');
  assert.equal(parsed.messages.length, 4);
  assert.match(parsed.messages[0].content, /not a header inside code fence/);
  assert.equal(parsed.messages[2].precededByDelimiter, true);

  const convs = segmentIntoConversations(parsed.messages, { gapMinutes: 30 });
  assert.equal(convs.length, 2);
  assert.equal(convs[1].segmentationReason, 'delimiter');
});

test('segments conversations by explicit ID, inactivity gap, and user switch', () => {
  const input = [
    { timestamp: '2026-12-07T09:00:00Z', conversation_id: 'explicit-1', role: 'user', content: 'Hello' },
    { timestamp: '2026-12-07T09:01:00Z', user_id: 'u1', role: 'user', content: 'First implicit message' },
    { timestamp: '2026-12-07T09:05:00Z', user_id: 'u1', role: 'assistant', content: 'Reply' },
    { timestamp: '2026-12-07T10:00:00Z', user_id: 'u1', role: 'user', content: 'After 55 min gap' },
    { timestamp: '2026-12-07T10:02:00Z', user_id: 'u2', role: 'user', content: 'Different user' },
    { timestamp: '2026-12-07T09:00:30Z', conversation_id: 'explicit-1', role: 'assistant', content: 'Interleaved reply' },
  ]
    .map((o) => JSON.stringify(o))
    .join('\n');

  const parsed = parseChatLog(input, 'mixed.jsonl');
  const convs = segmentIntoConversations(parsed.messages, { gapMinutes: 30 });

  assert.equal(convs.length, 4);
  assert.equal(convs[0].id, 'explicit-1');
  assert.equal(convs[0].messages.length, 2);
  assert.equal(convs[1].segmentationReason, 'single_stream');
  assert.equal(convs[2].segmentationReason, 'inactivity_gap');
  assert.equal(convs[3].segmentationReason, 'user_change');
});

test('estimates tokens reasonably across prose, code, and CJK text', () => {
  const proseTokens = estimateTextTokens('The quick brown fox jumps over the lazy dog.');
  assert.ok(proseTokens >= 8 && proseTokens <= 14, `unexpected prose tokens: ${proseTokens}`);

  const codeTokens = estimateTextTokens(
    'export function calculateTotalCost(items: LineItem[]): number { return items.reduce((a, b) => a + b.price, 0); }',
  );
  assert.ok(codeTokens >= 22 && codeTokens <= 45, `unexpected code tokens: ${codeTokens}`);

  const cjkTokens = estimateTextTokens('こんにちは世界');
  assert.ok(cjkTokens >= 9, `unexpected CJK tokens: ${cjkTokens}`);

  const msgEstimate = estimateMessageTokens('Hello world', 12);
  assert.equal(msgEstimate.totalTokens, msgEstimate.contentTokens + 4);
  assert.equal(msgEstimate.reportedTokens, 12);
});

test('resolves model pricing aliases, custom overrides, and fallbacks', () => {
  const sonnet = resolveModelPricing('anthropic/claude-3-5-sonnet-20241022');
  assert.equal(sonnet.modelKey, 'claude-3.5-sonnet');
  assert.equal(sonnet.isFallback, false);
  assert.equal(sonnet.inputPerMillionUsd, 3.0);

  const mini = resolveModelPricing('gpt-4o-mini-2024-07-18');
  assert.equal(mini.modelKey, 'gpt-4o-mini');
  assert.equal(mini.outputPerMillionUsd, 0.6);

  const custom = resolveModelPricing('my-internal-llm-v1', {
    'my-internal-llm': {
      displayName: 'Internal LLM',
      provider: 'Internal',
      inputPerMillionUsd: 0.5,
      outputPerMillionUsd: 1.5,
    },
  });
  assert.equal(custom.displayName, 'Internal LLM');
  assert.equal(custom.isFallback, false);

  const unknown = resolveModelPricing('mystery-model-9000');
  assert.equal(unknown.isFallback, true);
});

test('classifies prompt intents accurately and inherits context for short follow-ups', () => {
  assert.equal(
    classifyPrompt('TypeError: Cannot read properties of undefined. How do I fix this crash?').category,
    'debugging_troubleshooting',
  );
  assert.equal(
    classifyPrompt('Write a TypeScript function to validate email addresses with a regex.').category,
    'code_generation',
  );
  assert.equal(
    classifyPrompt('Refactor this function to be more readable and type-safe.').category,
    'code_review_refactoring',
  );
  assert.equal(
    classifyPrompt('Summarize these meeting notes into 3 bullet points and extract action items.').category,
    'summarization_extraction',
  );
  assert.equal(
    classifyPrompt('Draft a polite follow-up email to a client about an overdue invoice.').category,
    'writing_editing',
  );
  assert.equal(
    classifyPrompt('Translate this paragraph into German.').category,
    'translation_localization',
  );
  assert.equal(
    classifyPrompt('Compare PostgreSQL vs SQLite trade-offs for a read-heavy app.').category,
    'analysis_research',
  );
  assert.equal(
    classifyPrompt('Thanks!').category,
    'general_chat',
  );

  const followup = classifyPrompt('Now make it handle edge cases too.', 'code_generation');
  assert.equal(followup.category, 'code_generation');
  assert.equal(followup.inheritedFromPrevious, true);
});

test('runs full pipeline and renders md, json, csv, and txt reports', () => {
  const samplePath = path.resolve('samples/chat-log.jsonl');
  const raw = fs.readFileSync(samplePath, 'utf8');
  const report = analyzeChatLog(raw, {
    inputFile: 'samples/chat-log.jsonl',
    gapMinutes: 30,
    defaultModel: 'gpt-4o',
  });

  assert.equal(report.summary.totalConversations, 4);
  assert.equal(report.summary.totalMessages, 16);
  assert.equal(report.summary.totalPrompts, 8);
  assert.ok(report.summary.totalTokens > 500);
  assert.ok(report.summary.totalDirectCostUsd > 0);
  assert.ok(report.summary.totalCumulativeCostUsd >= report.summary.totalDirectCostUsd);
  assert.ok(report.byModel.length >= 4);
  assert.ok(report.byCategory.length >= 5);

  const md = renderReport(report, { format: 'md' });
  assert.match(md, /# AI Chat Log Analysis Report/);
  assert.match(md, /## Prompt Classification Breakdown/);
  assert.match(md, /conv-auth-debug/);

  const json = renderReport(report, { format: 'json' });
  const parsedJson = JSON.parse(json) as { summary: { totalConversations: number } };
  assert.equal(parsedJson.summary.totalConversations, 4);

  const csv = renderReport(report, { format: 'csv' });
  const csvLines = csv.trim().split('\n');
  assert.equal(csvLines.length, 17); // header + 16 messages

  const txt = renderReport(report, { format: 'txt' });
  assert.match(txt, /AI CHAT LOG ANALYSIS REPORT/);
});

test('batch CLI writes output report file end-to-end', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-analyzer-test-'));
  try {
    const outFile = path.join(tmpDir, 'nested', 'out.md');
    const result = runBatchCli(['samples/transcript.log', outFile, '--gap-minutes', '15']);
    assert.equal(result.exitCode, 0, result.stderr);
    assert.ok(fs.existsSync(outFile));
    const content = fs.readFileSync(outFile, 'utf8');
    assert.match(content, /AI Chat Log Analysis Report/);
    assert.match(content, /Code Generation/);
    assert.match(content, /Brainstorming & Ideation/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
