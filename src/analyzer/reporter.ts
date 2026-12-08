import type { AnalysisReport, ReportFormat } from './types.ts';

export interface RenderReportOptions {
  format: ReportFormat;
  compact?: boolean;
}

export function formatUsd(amount: number): string {
  if (amount === 0) return '$0.0000';
  if (amount < 0.01) return `$${amount.toFixed(6)}`;
  if (amount < 1) return `$${amount.toFixed(4)}`;
  return `$${amount.toFixed(2)}`;
}

export function formatInt(value: number): string {
  return value.toLocaleString('en-US');
}

export function formatDuration(durationMs?: number): string {
  if (durationMs === undefined) return '—';
  if (durationMs < 1000) return '<1s';
  const totalSeconds = Math.round(durationMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${seconds}s`;
  return `${seconds}s`;
}

function escapeMd(text: string): string {
  return text.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

function escapeCsv(value: string | number | boolean | undefined): string {
  if (value === undefined || value === null) return '';
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function asciiBar(percent: number, width = 20): string {
  const filled = Math.round((Math.max(0, Math.min(100, percent)) / 100) * width);
  return `${'#'.repeat(filled)}${'-'.repeat(Math.max(0, width - filled))}`;
}

export function renderReport(
  report: AnalysisReport,
  options: RenderReportOptions,
): string {
  switch (options.format) {
    case 'json':
      return `${JSON.stringify(report, null, 2)}\n`;
    case 'csv':
      return renderCsvReport(report);
    case 'txt':
      return renderTextReport(report, Boolean(options.compact));
    case 'md':
    default:
      return renderMarkdownReport(report, Boolean(options.compact));
  }
}

function renderMarkdownReport(report: AnalysisReport, compact: boolean): string {
  const { summary } = report;
  const lines: string[] = [];

  lines.push('# AI Chat Log Analysis Report');
  lines.push('');
  lines.push(`- **Input file:** \`${report.inputFile}\` (detected format: \`${report.detectedFormat}\`)`);
  lines.push(`- **Generated at:** ${report.generatedAt}`);
  lines.push(
    `- **Settings:** inactivity split = \`${report.options.gapMinutes} min\`, default model = \`${report.options.defaultModel}\`, primary billing mode = \`${report.options.billingMode}\``,
  );
  if (summary.dateRange) {
    lines.push(
      `- **Log time span:** ${summary.dateRange.earliest} -> ${summary.dateRange.latest}`,
    );
  }
  lines.push('');

  lines.push('## Executive Summary');
  lines.push('');
  lines.push('| Metric | Value |');
  lines.push('| --- | ---: |');
  lines.push(`| Conversations | ${formatInt(summary.totalConversations)} |`);
  lines.push(
    `| Messages (Prompts / Assistant / System / Tool) | ${formatInt(summary.totalMessages)} (${formatInt(summary.totalPrompts)} / ${formatInt(summary.totalAssistantMessages)} / ${formatInt(summary.totalSystemMessages)} / ${formatInt(summary.totalToolMessages)}) |`,
  );
  lines.push(`| Estimated Input Tokens (Direct) | ${formatInt(summary.totalInputTokens)} |`);
  lines.push(`| Estimated Output Tokens | ${formatInt(summary.totalOutputTokens)} |`);
  lines.push(`| Total Estimated Tokens (Direct) | ${formatInt(summary.totalTokens)} |`);
  lines.push(`| Estimated Cost (Direct Message Billing) | ${formatUsd(summary.totalDirectCostUsd)} |`);
  lines.push(
    `| Estimated Cost (Cumulative Multi-Turn Context) | ${formatUsd(summary.totalCumulativeCostUsd)} (${formatInt(summary.totalCumulativeInputTokens)} cumulative input tokens) |`,
  );
  lines.push(
    `| Average Messages / Conversation | ${summary.avgMessagesPerConversation.toFixed(2)} |`,
  );
  lines.push(
    `| Average Tokens / Conversation | ${formatInt(summary.avgTokensPerConversation)} |`,
  );
  lines.push(
    `| Average Cost / Conversation (${summary.activeBillingMode}) | ${formatUsd(summary.avgCostPerConversationUsd)} |`,
  );
  lines.push('');

  lines.push('## Breakdown by Model');
  lines.push('');
  if (report.byModel.length === 0) {
    lines.push('_No messages found._');
  } else {
    lines.push(
      '| Model | Provider | Rate (In / Out per 1M) | Messages | Input Tokens | Output Tokens | Direct Cost | Cumulative Cost |',
    );
    lines.push('| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |');
    for (const row of report.byModel) {
      const rateLabel = `$${row.inputRatePerMillionUsd} / $${row.outputRatePerMillionUsd}${row.isFallback ? ' *' : ''}`;
      lines.push(
        `| ${escapeMd(row.displayName)} | ${escapeMd(row.provider)} | ${rateLabel} | ${formatInt(row.messageCount)} | ${formatInt(row.inputTokens)} | ${formatInt(row.outputTokens)} | ${formatUsd(row.directCostUsd)} | ${formatUsd(row.cumulativeCostUsd)} |`,
      );
    }
  }
  lines.push('');

  lines.push('## Prompt Classification Breakdown');
  lines.push('');
  if (report.byCategory.length === 0) {
    lines.push('_No user prompts found._');
  } else {
    lines.push(
      '| Prompt Category | Prompts | Share | Distribution | Prompt Tokens | Paired Output Tokens | Direct Cost | Avg Confidence |',
    );
    lines.push('| --- | ---: | ---: | --- | ---: | ---: | ---: | ---: |');
    for (const row of report.byCategory) {
      lines.push(
        `| ${escapeMd(row.label)} | ${formatInt(row.promptCount)} | ${row.sharePercent.toFixed(1)}% | \`${asciiBar(row.sharePercent, 14)}\` | ${formatInt(row.promptTokens)} | ${formatInt(row.responseTokens)} | ${formatUsd(row.directCostUsd)} | ${(row.avgConfidence * 100).toFixed(0)}% |`,
      );
    }
  }
  lines.push('');

  lines.push('## Conversations Overview');
  lines.push('');
  if (report.conversations.length === 0) {
    lines.push('_No conversations segmented._');
  } else {
    lines.push(
      '| Conversation | Split Reason | Start Time | Duration | Prompts | Messages | Models | Dominant Intent | Tokens (In / Out) | Direct Cost | Cumulative Cost |',
    );
    lines.push('| --- | --- | --- | ---: | ---: | ---: | --- | --- | ---: | ---: | ---: |');
    for (const conv of report.conversations) {
      lines.push(
        `| \`${escapeMd(conv.id)}\` | ${conv.segmentationReason} | ${conv.startedAt ?? '—'} | ${formatDuration(conv.durationMs)} | ${formatInt(conv.promptCount)} | ${formatInt(conv.messageCount)} | ${escapeMd(conv.modelsUsed.join(', '))} | ${escapeMd(conv.dominantCategoryLabel)} | ${formatInt(conv.inputTokens)} / ${formatInt(conv.outputTokens)} | ${formatUsd(conv.directCostUsd)} | ${formatUsd(conv.cumulativeCostUsd)} |`,
      );
    }
  }
  lines.push('');

  if (!compact && report.conversations.length > 0) {
    lines.push('## Per-Conversation Message Breakdown');
    lines.push('');
    for (const conv of report.conversations) {
      lines.push(`### Conversation \`${conv.id}\` — ${conv.dominantCategoryLabel}`);
      lines.push('');
      lines.push(
        `- **Started:** ${conv.startedAt ?? '—'} | **Duration:** ${formatDuration(conv.durationMs)} | **Segmentation:** \`${conv.segmentationReason}\` | **Models:** ${conv.modelsUsed.join(', ')}`,
      );
      lines.push(
        `- **Totals:** ${formatInt(conv.totalTokens)} tokens (${formatInt(conv.inputTokens)} in / ${formatInt(conv.outputTokens)} out) | Direct cost: **${formatUsd(conv.directCostUsd)}** | Cumulative cost: **${formatUsd(conv.cumulativeCostUsd)}**`,
      );
      lines.push('');
      lines.push(
        '| # | Timestamp | Role | Model | Est. Tokens | Direct Cost | Prompt Purpose | Excerpt |',
      );
      lines.push('| ---: | --- | --- | --- | ---: | ---: | --- | --- |');

      for (let i = 0; i < conv.messages.length; i++) {
        const m = conv.messages[i];
        const purpose = m.classification
          ? `${m.classification.label} (${Math.round(m.classification.confidence * 100)}%)${m.classification.inheritedFromPrevious ? ' [follow-up]' : ''}`
          : '—';
        const tokenCell =
          m.tokenEstimate.reportedTokens !== undefined
            ? `${formatInt(m.tokenEstimate.totalTokens)} (rep: ${formatInt(m.tokenEstimate.reportedTokens)})`
            : formatInt(m.tokenEstimate.totalTokens);

        lines.push(
          `| ${i + 1} | ${m.timestamp ?? '—'} | ${m.role} | ${escapeMd(m.model)} | ${tokenCell} | ${formatUsd(m.directCostUsd)} | ${escapeMd(purpose)} | ${escapeMd(m.excerpt)} |`,
        );
      }
      lines.push('');
    }
  }

  if (report.warnings.length > 0) {
    lines.push('## Warnings & Notes');
    lines.push('');
    for (const warning of report.warnings) {
      lines.push(`- ${warning}`);
    }
    lines.push('');
  }

  return `${lines.join('\n')}\n`;
}

function renderCsvReport(report: AnalysisReport): string {
  const headers = [
    'conversation_id',
    'segmentation_reason',
    'message_number',
    'message_id',
    'timestamp',
    'role',
    'user_id',
    'model',
    'resolved_model_key',
    'used_fallback_pricing',
    'prompt_category',
    'prompt_category_label',
    'classification_confidence',
    'word_count',
    'char_count',
    'content_tokens',
    'framing_tokens',
    'estimated_tokens',
    'reported_tokens',
    'billing_direction',
    'direct_cost_usd',
    'cumulative_context_tokens',
    'cumulative_turn_cost_usd',
    'excerpt',
  ];

  const rows: string[] = [headers.join(',')];

  for (const conv of report.conversations) {
    for (let i = 0; i < conv.messages.length; i++) {
      const m = conv.messages[i];
      rows.push(
        [
          escapeCsv(conv.id),
          escapeCsv(conv.segmentationReason),
          escapeCsv(i + 1),
          escapeCsv(m.id),
          escapeCsv(m.timestamp),
          escapeCsv(m.role),
          escapeCsv(m.userId),
          escapeCsv(m.model),
          escapeCsv(m.resolvedModelKey),
          escapeCsv(m.usedFallbackPricing),
          escapeCsv(m.classification?.category),
          escapeCsv(m.classification?.label),
          escapeCsv(m.classification?.confidence),
          escapeCsv(m.wordCount),
          escapeCsv(m.charCount),
          escapeCsv(m.tokenEstimate.contentTokens),
          escapeCsv(m.tokenEstimate.framingTokens),
          escapeCsv(m.tokenEstimate.totalTokens),
          escapeCsv(m.tokenEstimate.reportedTokens),
          escapeCsv(m.billingDirection),
          escapeCsv(m.directCostUsd.toFixed(8)),
          escapeCsv(m.cumulativeContextTokens),
          escapeCsv(
            m.cumulativeTurnCostUsd !== undefined
              ? m.cumulativeTurnCostUsd.toFixed(8)
              : undefined,
          ),
          escapeCsv(m.excerpt),
        ].join(','),
      );
    }
  }

  return `${rows.join('\n')}\n`;
}

function renderTextReport(report: AnalysisReport, compact: boolean): string {
  const { summary } = report;
  const hr = '='.repeat(78);
  const subHr = '-'.repeat(78);
  const lines: string[] = [];

  lines.push(hr);
  lines.push('AI CHAT LOG ANALYSIS REPORT');
  lines.push(hr);
  lines.push(`Input File     : ${report.inputFile} (${report.detectedFormat})`);
  lines.push(`Generated At   : ${report.generatedAt}`);
  lines.push(
    `Settings       : gap=${report.options.gapMinutes}m | defaultModel=${report.options.defaultModel} | billing=${report.options.billingMode}`,
  );
  if (summary.dateRange) {
    lines.push(
      `Time Span      : ${summary.dateRange.earliest} -> ${summary.dateRange.latest}`,
    );
  }
  lines.push('');

  lines.push('SUMMARY');
  lines.push(subHr);
  lines.push(`Conversations           : ${formatInt(summary.totalConversations)}`);
  lines.push(
    `Messages                : ${formatInt(summary.totalMessages)} (${formatInt(summary.totalPrompts)} prompts, ${formatInt(summary.totalAssistantMessages)} assistant, ${formatInt(summary.totalSystemMessages)} system, ${formatInt(summary.totalToolMessages)} tool)`,
  );
  lines.push(
    `Estimated Tokens        : ${formatInt(summary.totalTokens)} (${formatInt(summary.totalInputTokens)} input / ${formatInt(summary.totalOutputTokens)} output)`,
  );
  lines.push(`Direct Estimated Cost   : ${formatUsd(summary.totalDirectCostUsd)}`);
  lines.push(
    `Cumulative Context Cost : ${formatUsd(summary.totalCumulativeCostUsd)} (${formatInt(summary.totalCumulativeInputTokens)} cumulative input tokens)`,
  );
  lines.push(
    `Avg per Conversation    : ${summary.avgMessagesPerConversation.toFixed(2)} msgs | ${formatInt(summary.avgTokensPerConversation)} tokens | ${formatUsd(summary.avgCostPerConversationUsd)}`,
  );
  lines.push('');

  lines.push('MODEL BREAKDOWN');
  lines.push(subHr);
  for (const row of report.byModel) {
    lines.push(
      `${row.displayName.padEnd(22)} | msgs=${String(row.messageCount).padStart(4)} | in=${formatInt(row.inputTokens).padStart(7)} | out=${formatInt(row.outputTokens).padStart(7)} | direct=${formatUsd(row.directCostUsd).padStart(10)} | cumul=${formatUsd(row.cumulativeCostUsd).padStart(10)}`,
    );
  }
  lines.push('');

  lines.push('PROMPT CLASSIFICATION');
  lines.push(subHr);
  for (const row of report.byCategory) {
    lines.push(
      `${row.label.padEnd(28)} | ${String(row.promptCount).padStart(3)} (${row.sharePercent.toFixed(1).padStart(5)}%) ${asciiBar(row.sharePercent, 14)} | cost=${formatUsd(row.directCostUsd).padStart(10)}`,
    );
  }
  lines.push('');

  lines.push('CONVERSATIONS');
  lines.push(subHr);
  for (const conv of report.conversations) {
    lines.push(
      `[${conv.id}] (${conv.segmentationReason}) | ${conv.dominantCategoryLabel} | ${conv.messageCount} msgs | ${formatInt(conv.totalTokens)} tok | direct=${formatUsd(conv.directCostUsd)} | cumul=${formatUsd(conv.cumulativeCostUsd)}`,
    );
    if (!compact) {
      for (let i = 0; i < conv.messages.length; i++) {
        const m = conv.messages[i];
        const purpose = m.classification ? ` [${m.classification.label}]` : '';
        lines.push(
          `   ${String(i + 1).padStart(2)}. ${m.role.padEnd(9)} (${m.model}) | ${String(m.tokenEstimate.totalTokens).padStart(5)} tok | ${formatUsd(m.directCostUsd).padStart(9)}${purpose} :: ${m.excerpt}`,
        );
      }
    }
  }

  if (report.warnings.length > 0) {
    lines.push('');
    lines.push('WARNINGS');
    lines.push(subHr);
    for (const w of report.warnings) {
      lines.push(`- ${w}`);
    }
  }

  return `${lines.join('\n')}\n`;
}
