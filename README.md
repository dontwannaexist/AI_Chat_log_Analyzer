# AI Chat Log Analyzer (Batch CLI)

A standalone batch script that reads an AI chat log file, segments exchanges into conversations, estimates per-message token counts and costs, classifies what each user prompt is for, and writes a structured report file. No UI, server, or external API keys required.

## Quick Start

```bash
# Generate a Markdown report from the sample JSONL log
npm run analyze -- samples/chat-log.jsonl reports/sample-report.md

# Generate JSON, CSV, or plain-text reports (inferred from extension or --format)
npm run analyze -- samples/chat-log.jsonl reports/sample-report.json
npm run analyze -- samples/chat-log.jsonl reports/sample-report.csv
npm run analyze -- samples/transcript.log reports/transcript-report.txt

# Run the automated test suite
npm test
```

## CLI Usage

```
npm run analyze -- <input-file> [output-file] [options]
npx tsx src/cli.ts <input-file> [output-file] [options]
```

### Options

| Flag | Description | Default |
| --- | --- | --- |
| `-i, --input <path>` | Input chat log file (`.jsonl`, `.json`, `.csv`, `.tsv`, `.log`, `.txt`) | Positional arg 1 |
| `-o, --output <path>` | Output report path | `<input>.report.<format>` |
| `-f, --format <fmt>` | Output format: `md`, `json`, `csv`, `txt` | Inferred from output extension (`md`) |
| `--input-format <fmt>` | Force input parser: `jsonl`, `json`, `csv`, `tsv`, `text` | Auto-detected |
| `--gap-minutes <num>` | Inactivity gap (minutes) to split ungrouped messages into conversations | `30` |
| `--default-model <name>` | Model assumed when log entries omit a model field | `gpt-4o` |
| `--billing-mode <mode>` | Primary summary cost mode: `direct` (per-message) or `cumulative` (full multi-turn context re-sent per reply) | `direct` |
| `--pricing-file <path>` | JSON file overriding or adding per-1M token USD pricing | Built-in catalog |
| `--compact` | Omit per-message tables in Markdown/text reports | `false` |
| `-h, --help` | Print CLI help | — |

## Supported Input Formats

- **JSONL / NDJSON** (`.jsonl`, `.ndjson`): One message object (`role`, `content`, optional `timestamp`, `conversation_id`, `user_id`, `model`, `tokens`) or exchange pair (`prompt`, `response`, optional `system`) per line.
- **JSON** (`.json`): Array of messages/exchanges, `{ messages: [...] }`, `{ exchanges: [...] }`, or `{ conversations: [{ id, messages: [...] }] }`.
- **CSV / TSV** (`.csv`, `.tsv`): Header-mapped columns supporting both single-message rows (`role`, `content`) and exchange rows (`prompt`, `response`).
- **Plain-Text Transcripts** (`.log`, `.txt`): Timestamped bracketed lines (`[ISO-8601] [model] USER: ...`), pipe-delimited logs, or simple `User:` / `Assistant:` blocks separated by `---`.

## What the Report Includes

1. **Conversation Segmentation**: Groups messages by explicit `conversation_id` / `session_id` / `thread_id`, or splits flat streams using inactivity gaps (`--gap-minutes`), user switches, explicit `---` delimiters, and `system` prompt resets.
2. **Token Estimation**: BPE-aware heuristic estimator accounting for prose words, camelCase/code identifiers, numbers, operators, indentation/newlines, CJK/Unicode, plus standard chat framing tokens (4 tokens/message).
3. **Cost Estimation**: Built-in per-1M input/output pricing for OpenAI, Anthropic, Google Gemini, DeepSeek, Llama, and Mistral models (with alias matching and `--pricing-file` overrides). Reports both **direct per-message cost** and **cumulative multi-turn context cost**.
4. **Prompt Classification**: Classifies every user prompt across 12 categories (`code_generation`, `debugging_troubleshooting`, `code_review_refactoring`, `writing_editing`, `summarization_extraction`, `analysis_research`, `explanation_learning`, `brainstorming_ideation`, `translation_localization`, `data_math`, `planning_workflow`, `general_chat`) with confidence scores and follow-up context inheritance.
