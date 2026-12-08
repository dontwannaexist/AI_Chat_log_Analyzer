#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { analyzeChatLog } from './analyzer/pipeline.ts';
import { formatInt, formatUsd, renderReport } from './analyzer/reporter.ts';
import type {
  BillingMode,
  InputFormat,
  PricingOverrideMap,
  ReportFormat,
} from './analyzer/types.ts';

export interface CliArgs {
  inputFile: string;
  outputFile: string;
  format: ReportFormat;
  inputFormat?: InputFormat;
  gapMinutes: number;
  defaultModel: string;
  billingMode: BillingMode;
  pricingFile?: string;
  compact: boolean;
  showHelp: boolean;
}

const VALID_REPORT_FORMATS = new Set<ReportFormat>(['md', 'json', 'csv', 'txt']);
const VALID_INPUT_FORMATS = new Set<InputFormat>(['jsonl', 'json', 'csv', 'tsv', 'text']);
const VALID_BILLING_MODES = new Set<BillingMode>(['direct', 'cumulative']);

export function getHelpText(): string {
  return [
    'AI Chat Log Analyzer — Batch CLI',
    '',
    'Usage:',
    '  npm run analyze -- <input-file> [output-file] [options]',
    '  npx tsx src/cli.ts <input-file> [output-file] [options]',
    '',
    'Options:',
    '  -i, --input <path>           Path to chat log file (.jsonl, .json, .csv, .tsv, .log, .txt)',
    '  -o, --output <path>          Path to write report (default: <input>.report.<format>)',
    '  -f, --format <fmt>           Report format: md | json | csv | txt (inferred from output ext)',
    '      --input-format <fmt>     Force input parser: jsonl | json | csv | tsv | text',
    '      --gap-minutes <num>      Minutes of inactivity before splitting conversations (default: 30)',
    '      --default-model <name>   Fallback model name if omitted in log (default: gpt-4o)',
    '      --billing-mode <mode>    Primary summary cost mode: direct | cumulative (default: direct)',
    '      --pricing-file <path>    JSON file with custom per-1M token USD rates',
    '      --compact                Omit per-message tables in Markdown/text reports',
    '  -h, --help                   Show this help message',
    '',
    'Examples:',
    '  npm run analyze -- samples/chat-log.jsonl reports/chat-report.md',
    '  npm run analyze -- samples/chat-log.jsonl reports/chat-report.json --billing-mode cumulative',
    '  npm run analyze -- samples/transcript.log reports/transcript.csv --gap-minutes 20',
  ].join('\n');
}

function inferReportFormatFromPath(filePath: string): ReportFormat | undefined {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.md' || ext === '.markdown') return 'md';
  if (ext === '.json') return 'json';
  if (ext === '.csv') return 'csv';
  if (ext === '.txt' || ext === '.log') return 'txt';
  return undefined;
}

export function parseCliArgs(argv: string[]): CliArgs {
  const positional: string[] = [];
  let inputFile: string | undefined;
  let outputFile: string | undefined;
  let format: ReportFormat | undefined;
  let inputFormat: InputFormat | undefined;
  let gapMinutes = 30;
  let defaultModel = 'gpt-4o';
  let billingMode: BillingMode = 'direct';
  let pricingFile: string | undefined;
  let compact = false;
  let showHelp = false;

  const requireValue = (flag: string, nextVal: string | undefined): string => {
    if (!nextVal || nextVal.startsWith('-')) {
      throw new Error(`Missing value for ${flag}`);
    }
    return nextVal;
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      showHelp = true;
      continue;
    }
    if (arg === '--compact') {
      compact = true;
      continue;
    }
    if (arg === '-i' || arg === '--input') {
      inputFile = requireValue(arg, argv[++i]);
      continue;
    }
    if (arg === '-o' || arg === '--output') {
      outputFile = requireValue(arg, argv[++i]);
      continue;
    }
    if (arg === '-f' || arg === '--format') {
      const val = requireValue(arg, argv[++i]).toLowerCase() as ReportFormat;
      if (!VALID_REPORT_FORMATS.has(val)) {
        throw new Error(`Invalid --format "${val}". Expected: md, json, csv, or txt.`);
      }
      format = val;
      continue;
    }
    if (arg === '--input-format') {
      const val = requireValue(arg, argv[++i]).toLowerCase() as InputFormat;
      if (!VALID_INPUT_FORMATS.has(val)) {
        throw new Error(
          `Invalid --input-format "${val}". Expected: jsonl, json, csv, tsv, or text.`,
        );
      }
      inputFormat = val;
      continue;
    }
    if (arg === '--gap-minutes') {
      const raw = requireValue(arg, argv[++i]);
      const parsed = Number(raw);
      if (!Number.isFinite(parsed) || parsed <= 0) {
        throw new Error(`Invalid --gap-minutes "${raw}". Must be a positive number.`);
      }
      gapMinutes = parsed;
      continue;
    }
    if (arg === '--default-model') {
      defaultModel = requireValue(arg, argv[++i]);
      continue;
    }
    if (arg === '--billing-mode') {
      const val = requireValue(arg, argv[++i]).toLowerCase() as BillingMode;
      if (!VALID_BILLING_MODES.has(val)) {
        throw new Error(`Invalid --billing-mode "${val}". Expected: direct or cumulative.`);
      }
      billingMode = val;
      continue;
    }
    if (arg === '--pricing-file') {
      pricingFile = requireValue(arg, argv[++i]);
      continue;
    }
    if (arg.startsWith('-')) {
      throw new Error(`Unknown option: ${arg}`);
    }
    positional.push(arg);
  }

  if (showHelp) {
    return {
      inputFile: '',
      outputFile: '',
      format: 'md',
      gapMinutes,
      defaultModel,
      billingMode,
      compact,
      showHelp: true,
    };
  }

  inputFile = inputFile ?? positional[0];
  outputFile = outputFile ?? positional[1];

  if (!inputFile) {
    throw new Error('Input file is required. Run with --help for usage.');
  }

  const inferredFormat = outputFile ? inferReportFormatFromPath(outputFile) : undefined;
  const resolvedFormat: ReportFormat = format ?? inferredFormat ?? 'md';

  if (!outputFile) {
    const parsedPath = path.parse(inputFile);
    outputFile = path.join(
      parsedPath.dir || '.',
      `${parsedPath.name}.report.${resolvedFormat}`,
    );
  }

  return {
    inputFile,
    outputFile,
    format: resolvedFormat,
    inputFormat,
    gapMinutes,
    defaultModel,
    billingMode,
    pricingFile,
    compact,
    showHelp: false,
  };
}

function loadPricingFile(pricingPath: string): PricingOverrideMap {
  const absPath = path.resolve(pricingPath);
  if (!fs.existsSync(absPath)) {
    throw new Error(`Pricing file not found: ${pricingPath}`);
  }
  const raw = fs.readFileSync(absPath, 'utf8');
  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Pricing file must contain a JSON object mapping model names to rates.');
  }

  const overrides: PricingOverrideMap = {};
  for (const [modelName, value] of Object.entries(parsed as Record<string, unknown>)) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw new Error(`Invalid pricing entry for model "${modelName}".`);
    }
    const obj = value as Record<string, unknown>;
    const inputRate = Number(obj.inputPerMillionUsd);
    const outputRate = Number(obj.outputPerMillionUsd);
    if (!Number.isFinite(inputRate) || inputRate < 0 || !Number.isFinite(outputRate) || outputRate < 0) {
      throw new Error(
        `Model "${modelName}" must specify non-negative numeric inputPerMillionUsd and outputPerMillionUsd.`,
      );
    }
    overrides[modelName] = {
      ...(typeof obj.displayName === 'string' ? { displayName: obj.displayName } : {}),
      ...(typeof obj.provider === 'string' ? { provider: obj.provider } : {}),
      inputPerMillionUsd: inputRate,
      outputPerMillionUsd: outputRate,
    };
  }
  return overrides;
}

export function runBatchCli(argv: string[]): { exitCode: number; stdout: string; stderr: string } {
  try {
    const args = parseCliArgs(argv);
    if (args.showHelp) {
      return { exitCode: 0, stdout: `${getHelpText()}\n`, stderr: '' };
    }

    const absInput = path.resolve(args.inputFile);
    if (!fs.existsSync(absInput)) {
      return {
        exitCode: 1,
        stdout: '',
        stderr: `Error: Input file not found: ${args.inputFile}\n`,
      };
    }

    const pricingOverrides = args.pricingFile
      ? loadPricingFile(args.pricingFile)
      : undefined;

    const rawContent = fs.readFileSync(absInput, 'utf8');
    const report = analyzeChatLog(rawContent, {
      inputFile: args.inputFile,
      inputFormat: args.inputFormat,
      gapMinutes: args.gapMinutes,
      defaultModel: args.defaultModel,
      billingMode: args.billingMode,
      pricingOverrides,
    });

    const rendered = renderReport(report, {
      format: args.format,
      compact: args.compact,
    });

    const absOutput = path.resolve(args.outputFile);
    fs.mkdirSync(path.dirname(absOutput), { recursive: true });
    fs.writeFileSync(absOutput, rendered, 'utf8');

    const { summary } = report;
    const summaryLines = [
      `Analyzed ${formatInt(summary.totalMessages)} messages (${formatInt(summary.totalPrompts)} prompts) across ${formatInt(summary.totalConversations)} conversation(s).`,
      `Estimated tokens: ${formatInt(summary.totalTokens)} (${formatInt(summary.totalInputTokens)} in / ${formatInt(summary.totalOutputTokens)} out).`,
      `Estimated cost: ${formatUsd(summary.totalDirectCostUsd)} direct | ${formatUsd(summary.totalCumulativeCostUsd)} cumulative context.`,
      `Report written to: ${args.outputFile} (${args.format})`,
    ];
    if (report.warnings.length > 0) {
      summaryLines.push(`Warnings: ${report.warnings.length} (see report for details)`);
    }

    return {
      exitCode: 0,
      stdout: `${summaryLines.join('\n')}\n`,
      stderr: '',
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      exitCode: 1,
      stdout: '',
      stderr: `Error: ${message}\n`,
    };
  }
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectExecution) {
  const result = runBatchCli(process.argv.slice(2));
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  process.exit(result.exitCode);
}
