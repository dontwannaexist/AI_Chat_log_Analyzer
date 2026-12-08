import { formatInt, formatUsd } from '../analyzer/reporter.ts';
import type { AnalysisReport, PromptCategory } from '../analyzer/types.ts';

interface SummaryMetricsProps {
  report: AnalysisReport;
  selectedCategory: PromptCategory | 'all';
  onSelectCategory: (category: PromptCategory | 'all') => void;
}

export function SummaryMetrics({
  report,
  selectedCategory,
  onSelectCategory,
}: SummaryMetricsProps) {
  const { summary, byCategory, byModel } = report;
  const topCategory = byCategory[0];
  const isCumulative = summary.activeBillingMode === 'cumulative';

  const alternateCostLabel = isCumulative
    ? `Direct: ${formatUsd(summary.totalDirectCostUsd)}`
    : `Cumulative: ${formatUsd(summary.totalCumulativeCostUsd)}`;

  return (
    <div className="space-y-6">
      {/* 4-Column Flat KPI Band */}
      <section
        aria-label="Summary metrics"
        className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 bg-white border border-slate-200 rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-slate-200"
      >
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Conversations</p>
          <p className="mt-1.5 text-2xl font-semibold tracking-tight text-slate-900 font-mono tabular-nums">
            {formatInt(summary.totalConversations)}
          </p>
          <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
            {formatInt(summary.totalMessages)} messages · avg{' '}
            {summary.avgMessagesPerConversation.toFixed(1)} / conv
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">
            {isCumulative ? 'Estimated Tokens (Cumulative In)' : 'Estimated Tokens'}
          </p>
          <p className="mt-1.5 text-2xl font-semibold tracking-tight text-slate-900 font-mono tabular-nums">
            {formatInt(
              isCumulative
                ? summary.totalCumulativeInputTokens + summary.totalOutputTokens
                : summary.totalTokens,
            )}
          </p>
          <p className="mt-1.5 text-xs text-slate-500 font-mono tabular-nums">
            {formatInt(
              isCumulative ? summary.totalCumulativeInputTokens : summary.totalInputTokens,
            )}{' '}
            in · {formatInt(summary.totalOutputTokens)} out
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">
            Estimated Cost ({isCumulative ? 'Cumulative' : 'Direct'})
          </p>
          <p className="mt-1.5 text-2xl font-semibold tracking-tight text-slate-900 font-mono tabular-nums">
            {formatUsd(summary.activeTotalCostUsd)}
          </p>
          <p className="mt-1.5 text-xs text-slate-500 font-mono tabular-nums">
            {alternateCostLabel}
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Prompts Classified</p>
          <p className="mt-1.5 text-2xl font-semibold tracking-tight text-slate-900 font-mono tabular-nums">
            {formatInt(summary.totalPrompts)}
          </p>
          <p className="mt-1.5 text-xs text-slate-500 truncate">
            {topCategory
              ? `Top: ${topCategory.label} (${topCategory.sharePercent.toFixed(0)}%)`
              : 'No user prompts detected'}
          </p>
        </div>
      </section>

      {/* Two-Column Breakdown Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
        {/* Prompt Purpose Breakdown */}
        <section className="xl:col-span-5 bg-white border border-slate-200 rounded-lg p-5 flex flex-col">
          <div className="flex items-center justify-between gap-4 mb-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Prompt Purpose Breakdown
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Select a category to filter conversations below.
              </p>
            </div>
            {selectedCategory !== 'all' && (
              <button
                type="button"
                onClick={() => onSelectCategory('all')}
                className="text-xs font-medium text-blue-700 hover:text-blue-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Show all
              </button>
            )}
          </div>

          {byCategory.length === 0 ? (
            <p className="text-sm text-slate-500 py-6">No user prompts found in log.</p>
          ) : (
            <div className="space-y-3 flex-1">
              {byCategory.map((row) => {
                const isSelected = selectedCategory === row.category;
                return (
                  <button
                    key={row.category}
                    type="button"
                    onClick={() =>
                      onSelectCategory(isSelected ? 'all' : row.category)
                    }
                    className={`w-full text-left rounded-md px-2.5 py-2 -mx-2.5 transition-colors cursor-pointer ${
                      isSelected ? 'bg-blue-50/80' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-baseline justify-between gap-3">
                      <span
                        className={`text-xs font-medium truncate ${
                          isSelected ? 'text-blue-800' : 'text-slate-800'
                        }`}
                      >
                        {row.label}
                      </span>
                      <span className="text-xs font-mono tabular-nums text-slate-600 shrink-0">
                        {formatInt(row.promptCount)} · {row.sharePercent.toFixed(1)}% ·{' '}
                        {formatUsd(row.directCostUsd)}
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-opacity ${
                          isSelected ? 'bg-blue-700' : 'bg-slate-800'
                        }`}
                        style={{ width: `${Math.max(3, row.sharePercent)}%` }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Model Usage & Cost Table */}
        <section className="xl:col-span-7 bg-white border border-slate-200 rounded-lg p-5 flex flex-col">
          <div className="mb-4">
            <h2 className="text-sm font-semibold text-slate-900">
              Cost & Token Breakdown by Model
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Direct per-message spend compared with cumulative multi-turn context cost.
            </p>
          </div>

          {byModel.length === 0 ? (
            <p className="text-sm text-slate-500 py-6">No model usage recorded.</p>
          ) : (
            <div className="overflow-x-auto -mx-5 px-5 flex-1">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                    <th className="py-2.5 pr-3">Model</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">
                      Rate / 1M
                    </th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">Msgs</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">
                      Tokens (In / Out)
                    </th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">Direct</th>
                    <th className="py-2.5 pl-3 text-right whitespace-nowrap">
                      Cumulative
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {byModel.map((row) => (
                    <tr key={row.modelKey} className="hover:bg-slate-50/80">
                      <td className="py-2.5 pr-3">
                        <div className="font-medium text-slate-900 whitespace-nowrap">
                          {row.displayName}
                        </div>
                        <div className="text-[11px] text-slate-500 whitespace-nowrap">
                          {row.provider}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                        ${row.inputRatePerMillionUsd} / ${row.outputRatePerMillionUsd}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                        {formatInt(row.messageCount)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {formatInt(row.inputTokens)} / {formatInt(row.outputTokens)}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap ${
                          !isCumulative ? 'font-semibold text-slate-900' : 'text-slate-600'
                        }`}
                      >
                        {formatUsd(row.directCostUsd)}
                      </td>
                      <td
                        className={`py-2.5 pl-3 text-right font-mono tabular-nums whitespace-nowrap ${
                          isCumulative ? 'font-semibold text-slate-900' : 'text-slate-600'
                        }`}
                      >
                        {formatUsd(row.cumulativeCostUsd)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
