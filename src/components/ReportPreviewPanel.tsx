import { useMemo, useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import { formatDuration, formatInt, formatUsd, renderReport } from '../analyzer/reporter.ts';
import type { AnalysisReport, ReportFormat } from '../analyzer/types.ts';

type PreviewTab = 'formatted' | 'md' | 'json' | 'csv';

interface ReportPreviewPanelProps {
  report: AnalysisReport;
  onDownload: (format: ReportFormat, compact: boolean) => void;
}

const MAX_FORMATTED_CONVS = 25;
const MAX_RAW_PREVIEW_CHARS = 150_000;

export function ReportPreviewPanel({ report, onDownload }: ReportPreviewPanelProps) {
  const [activeTab, setActiveTab] = useState<PreviewTab>('formatted');
  const [compact, setCompact] = useState(false);
  const [copied, setCopied] = useState(false);

  const rawText = useMemo(() => {
    if (activeTab === 'formatted') return null;
    return renderReport(report, { format: activeTab, compact });
  }, [report, activeTab, compact]);

  const truncatedRawPreview = useMemo(() => {
    if (rawText === null) return null;
    if (rawText.length <= MAX_RAW_PREVIEW_CHARS) {
      return { text: rawText, isTruncated: false };
    }
    return {
      text: `${rawText.slice(0, MAX_RAW_PREVIEW_CHARS)}\n\n... [Preview truncated at 150 KB — click Download above for the full report]`,
      isTruncated: true,
    };
  }, [rawText]);

  const previewConversations = useMemo(
    () => report.conversations.slice(0, MAX_FORMATTED_CONVS),
    [report.conversations],
  );
  const hiddenConversationCount = Math.max(
    0,
    report.conversations.length - previewConversations.length,
  );

  const handleCopy = async () => {
    try {
      const fmt: ReportFormat = activeTab === 'formatted' ? 'md' : activeTab;
      const textToCopy = rawText ?? renderReport(report, { format: fmt, compact });
      await navigator.clipboard.writeText(textToCopy);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <section
      id="report-preview"
      className="bg-white border border-slate-200 rounded-lg overflow-hidden"
    >
      {/* Header & Format Switcher */}
      <div className="p-5 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">Report Preview & Export</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Generated directly by the analyzer reporter — identical to batch CLI output.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Format Tabs */}
          <div
            role="tablist"
            aria-label="Report preview format"
            className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg"
          >
            {(
              [
                ['formatted', 'Formatted'],
                ['md', 'Markdown'],
                ['json', 'JSON'],
                ['csv', 'CSV'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={activeTab === key}
                onClick={() => setActiveTab(key)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === key
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {(activeTab === 'formatted' || activeTab === 'md') && (
            <label className="inline-flex items-center gap-2 text-xs text-slate-600 select-none cursor-pointer whitespace-nowrap">
              <input
                type="checkbox"
                checked={compact}
                onChange={(e) => setCompact(e.target.checked)}
                className="rounded border-slate-300 text-blue-700 focus:ring-blue-600 cursor-pointer"
              />
              Compact (--compact)
            </label>
          )}
        </div>
      </div>

      {/* Export Action Strip */}
      <div className="px-5 py-3 bg-slate-50/70 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onDownload('md', compact)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Download Markdown
          </button>
          <button
            type="button"
            onClick={() => onDownload('json', false)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Download JSON
          </button>
          <button
            type="button"
            onClick={() => onDownload('csv', false)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Download CSV
          </button>
        </div>

        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {copied ? (
            <>
              <Check className="w-3.5 h-3.5 text-emerald-700" />
              Copied to clipboard
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5" />
              Copy {activeTab === 'formatted' ? 'Markdown' : activeTab.toUpperCase()}
            </>
          )}
        </button>
      </div>

      {/* Preview Body */}
      {activeTab === 'formatted' ? (
        <div className="p-6 max-h-[620px] overflow-y-auto space-y-6 text-sm text-slate-800">
          {/* Document Header */}
          <div className="pb-4 border-b border-slate-200">
            <h3 className="text-lg font-semibold text-slate-900">
              AI Chat Log Analysis Report
            </h3>
            <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
              <span>
                Input: <span className="font-mono text-slate-700">{report.inputFile}</span>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Format:{' '}
                <span className="font-mono text-slate-700">{report.detectedFormat}</span>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Split gap:{' '}
                <span className="font-mono text-slate-700 tabular-nums">
                  {report.options.gapMinutes} min
                </span>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Default model:{' '}
                <span className="font-mono text-slate-700">
                  {report.options.defaultModel}
                </span>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Billing:{' '}
                <span className="font-mono text-slate-700">
                  {report.options.billingMode}
                </span>
              </span>
            </div>
          </div>

          {/* Executive Summary Table */}
          <div>
            <h4 className="text-xs font-semibold text-slate-900 mb-2.5">
              Executive Summary
            </h4>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <tbody className="divide-y divide-slate-100">
                  <tr>
                    <td className="py-1.5 pr-4 text-slate-600">Conversations</td>
                    <td className="py-1.5 text-right font-mono tabular-nums font-medium text-slate-900">
                      {formatInt(report.summary.totalConversations)}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-1.5 pr-4 text-slate-600">
                      Messages (Prompts / Assistant / System / Tool)
                    </td>
                    <td className="py-1.5 text-right font-mono tabular-nums text-slate-900">
                      {formatInt(report.summary.totalMessages)} (
                      {formatInt(report.summary.totalPrompts)} /{' '}
                      {formatInt(report.summary.totalAssistantMessages)} /{' '}
                      {formatInt(report.summary.totalSystemMessages)} /{' '}
                      {formatInt(report.summary.totalToolMessages)})
                    </td>
                  </tr>
                  <tr>
                    <td className="py-1.5 pr-4 text-slate-600">
                      Estimated Tokens (Input / Output / Total)
                    </td>
                    <td className="py-1.5 text-right font-mono tabular-nums text-slate-900">
                      {formatInt(report.summary.totalInputTokens)} /{' '}
                      {formatInt(report.summary.totalOutputTokens)} /{' '}
                      {formatInt(report.summary.totalTokens)}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-1.5 pr-4 text-slate-600">
                      Estimated Cost (Direct Message Billing)
                    </td>
                    <td className="py-1.5 text-right font-mono tabular-nums font-medium text-slate-900">
                      {formatUsd(report.summary.totalDirectCostUsd)}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-1.5 pr-4 text-slate-600">
                      Estimated Cost (Cumulative Multi-Turn Context)
                    </td>
                    <td className="py-1.5 text-right font-mono tabular-nums font-medium text-slate-900">
                      {formatUsd(report.summary.totalCumulativeCostUsd)} (
                      {formatInt(report.summary.totalCumulativeInputTokens)} in)
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* Conversations Summary */}
          <div>
            <h4 className="text-xs font-semibold text-slate-900 mb-2.5">
              Conversations Overview
              {hiddenConversationCount > 0 && (
                <span className="ml-2 font-normal text-slate-500">
                  (showing first {previewConversations.length} of{' '}
                  {formatInt(report.conversations.length)})
                </span>
              )}
            </h4>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 pr-3 font-medium">Conversation</th>
                    <th className="py-2 px-3 font-medium">Dominant Intent</th>
                    <th className="py-2 px-3 font-medium">Models</th>
                    <th className="py-2 px-3 text-right font-medium">Duration</th>
                    <th className="py-2 px-3 text-right font-medium">Tokens</th>
                    <th className="py-2 pl-3 text-right font-medium">Cost</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {previewConversations.map((conv) => (
                    <tr key={conv.id}>
                      <td className="py-2 pr-3 font-mono text-slate-900 whitespace-nowrap">
                        {conv.id}
                      </td>
                      <td className="py-2 px-3 text-slate-700 whitespace-nowrap">
                        {conv.dominantCategoryLabel}
                      </td>
                      <td className="py-2 px-3 text-slate-600 whitespace-nowrap">
                        {conv.modelsUsed.join(', ')}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                        {formatDuration(conv.durationMs)}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                        {formatInt(conv.totalTokens)}
                      </td>
                      <td className="py-2 pl-3 text-right font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap">
                        {formatUsd(
                          report.options.billingMode === 'cumulative'
                            ? conv.cumulativeCostUsd
                            : conv.directCostUsd,
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Detailed Per-Conversation Messages (unless compact) */}
          {!compact && previewConversations.length > 0 && (
            <div className="space-y-4">
              <h4 className="text-xs font-semibold text-slate-900">
                Per-Conversation Message Ledger
              </h4>
              {previewConversations.map((conv) => (
                <div
                  key={conv.id}
                  className="pt-3 border-t border-slate-200 space-y-2"
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div className="text-xs">
                      <span className="font-mono font-semibold text-slate-900">
                        {conv.id}
                      </span>{' '}
                      <span className="text-slate-500">— {conv.dominantCategoryLabel}</span>
                    </div>
                    <div className="font-mono text-xs tabular-nums text-slate-600">
                      {formatInt(conv.totalTokens)} tok · {formatUsd(conv.directCostUsd)}{' '}
                      direct
                    </div>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-100 text-[11px] text-slate-500">
                          <th className="py-1.5 pr-2 font-medium">#</th>
                          <th className="py-1.5 px-2 font-medium">Role</th>
                          <th className="py-1.5 px-2 text-right font-medium">Tokens</th>
                          <th className="py-1.5 px-2 text-right font-medium">Cost</th>
                          <th className="py-1.5 px-2 font-medium">Purpose</th>
                          <th className="py-1.5 pl-2 font-medium">Excerpt</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {conv.messages.map((m, idx) => (
                          <tr key={`${conv.id}-${m.id}-${idx}`}>
                            <td className="py-1.5 pr-2 font-mono tabular-nums text-slate-400">
                              {idx + 1}
                            </td>
                            <td className="py-1.5 px-2 capitalize text-slate-700 whitespace-nowrap">
                              {m.role}
                            </td>
                            <td className="py-1.5 px-2 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                              {formatInt(m.tokenEstimate.totalTokens)}
                            </td>
                            <td className="py-1.5 px-2 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                              {formatUsd(m.directCostUsd)}
                            </td>
                            <td className="py-1.5 px-2 text-slate-600 whitespace-nowrap">
                              {m.classification ? m.classification.label : '—'}
                            </td>
                            <td className="py-1.5 pl-2 text-slate-600 truncate max-w-sm">
                              {m.excerpt}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
              {hiddenConversationCount > 0 && (
                <p className="pt-2 text-xs text-slate-500">
                  {formatInt(hiddenConversationCount)} additional conversations omitted
                  from the inline preview for responsiveness. Use the Download buttons
                  above to export the complete report.
                </p>
              )}
            </div>
          )}

          {report.warnings.length > 0 && (
            <div className="pt-4 border-t border-slate-200">
              <h4 className="text-xs font-semibold text-amber-800 mb-2">
                Warnings & Notes
              </h4>
              <ul className="list-disc pl-5 space-y-1 text-xs text-slate-700">
                {report.warnings.map((w, idx) => (
                  <li key={idx}>{w}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      ) : (
        <pre className="p-5 max-h-[620px] overflow-auto bg-slate-950 text-slate-100 font-mono text-xs leading-relaxed">
          {truncatedRawPreview?.text ?? ''}
        </pre>
      )}
    </section>
  );
}
