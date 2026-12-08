import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Search, X } from 'lucide-react';
import { CATEGORY_LABELS } from '../analyzer/classifier.ts';
import { formatDuration, formatInt, formatUsd } from '../analyzer/reporter.ts';
import type {
  AnalyzedConversation,
  BillingMode,
  PromptCategory,
} from '../analyzer/types.ts';

interface ConversationExplorerProps {
  conversations: AnalyzedConversation[];
  billingMode: BillingMode;
  selectedCategory: PromptCategory | 'all';
  onSelectCategory: (category: PromptCategory | 'all') => void;
}

const SPLIT_REASON_LABELS: Record<string, string> = {
  explicit_id: 'Explicit ID',
  inactivity_gap: 'Inactivity gap',
  user_change: 'User switch',
  system_reset: 'System reset',
  delimiter: 'Delimiter',
  single_stream: 'Single stream',
};

function formatShortTime(iso?: string): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toISOString().replace('T', ' ').slice(0, 19);
}

const PAGE_SIZE = 50;

export function ConversationExplorer({
  conversations,
  billingMode,
  selectedCategory,
  onSelectCategory,
}: ConversationExplorerProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() =>
    conversations[0] ? new Set([conversations[0].id]) : new Set(),
  );
  const [expandedMessageIds, setExpandedMessageIds] = useState<Set<string>>(new Set());

  const filteredConversations = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return conversations.filter((conv) => {
      if (selectedCategory !== 'all') {
        const matchesCat =
          conv.dominantCategory === selectedCategory ||
          conv.messages.some((m) => m.classification?.category === selectedCategory);
        if (!matchesCat) return false;
      }
      if (!query) return true;
      return (
        conv.id.toLowerCase().includes(query) ||
        conv.dominantCategoryLabel.toLowerCase().includes(query) ||
        conv.modelsUsed.some((m) => m.toLowerCase().includes(query)) ||
        conv.messages.some(
          (m) =>
            m.content.toLowerCase().includes(query) ||
            m.classification?.label.toLowerCase().includes(query),
        )
      );
    });
  }, [conversations, selectedCategory, searchQuery]);

  const visibleConversations = useMemo(
    () => filteredConversations.slice(0, visibleCount),
    [filteredConversations, visibleCount],
  );

  const toggleConversation = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleMessageFullText = (msgKey: string) => {
    setExpandedMessageIds((prev) => {
      const next = new Set(prev);
      if (next.has(msgKey)) next.delete(msgKey);
      else next.add(msgKey);
      return next;
    });
  };

  const expandAll = () => {
    setExpandedIds(new Set(visibleConversations.map((c) => c.id)));
  };

  const collapseAll = () => {
    setExpandedIds(new Set());
  };

  return (
    <section className="bg-white border border-slate-200 rounded-lg">
      {/* Toolbar */}
      <div className="p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">
            Segmented Conversations
          </h2>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            Showing {filteredConversations.length} of {conversations.length} conversations
            {selectedCategory !== 'all' ? (
              <>
                {' '}
                · Filtered by{' '}
                <span className="font-medium text-slate-800">
                  {CATEGORY_LABELS[selectedCategory]}
                </span>
              </>
            ) : null}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {selectedCategory !== 'all' && (
            <button
              type="button"
              onClick={() => onSelectCategory('all')}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Clear filter
              <X className="w-3.5 h-3.5" />
            </button>
          )}

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search messages or models..."
              aria-label="Search conversations"
              className="h-8 w-56 rounded-lg border border-slate-300 bg-white pl-8 pr-7 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-500 pl-1">
            <button
              type="button"
              onClick={expandAll}
              className="hover:text-slate-900 font-medium whitespace-nowrap cursor-pointer"
            >
              Expand all
            </button>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={collapseAll}
              className="hover:text-slate-900 font-medium whitespace-nowrap cursor-pointer"
            >
              Collapse all
            </button>
          </div>
        </div>
      </div>

      {/* Conversations List */}
      {filteredConversations.length === 0 ? (
        <div className="p-8 text-center">
          <p className="text-sm text-slate-600">No conversations match your current filter.</p>
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              onSelectCategory('all');
            }}
            className="mt-2 text-xs font-medium text-blue-700 hover:text-blue-900 cursor-pointer"
          >
            Reset filters
          </button>
        </div>
      ) : (
        <div className="divide-y divide-slate-200">
          {visibleConversations.map((conv) => {
            const isExpanded = expandedIds.has(conv.id);
            const primaryCost =
              billingMode === 'cumulative' ? conv.cumulativeCostUsd : conv.directCostUsd;

            return (
              <div key={conv.id}>
                <button
                  type="button"
                  onClick={() => toggleConversation(conv.id)}
                  aria-expanded={isExpanded}
                  className="w-full px-5 py-3.5 text-left hover:bg-slate-50/90 transition-colors flex flex-col md:flex-row md:items-center justify-between gap-2 cursor-pointer"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <span className="mt-0.5 text-slate-400 shrink-0">
                      {isExpanded ? (
                        <ChevronDown className="w-4 h-4" />
                      ) : (
                        <ChevronRight className="w-4 h-4" />
                      )}
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                        <span className="font-mono text-xs font-semibold text-slate-900">
                          {conv.id}
                        </span>
                        <span className="text-xs font-medium text-slate-700">
                          {conv.dominantCategoryLabel}
                        </span>
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                        <span>
                          {SPLIT_REASON_LABELS[conv.segmentationReason] ??
                            conv.segmentationReason}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{conv.modelsUsed.join(', ')}</span>
                        {conv.startedAt && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              {formatShortTime(conv.startedAt)}
                            </span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {formatDuration(conv.durationMs)}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-4 pl-6 md:pl-0 shrink-0 font-mono text-xs tabular-nums">
                    <span className="text-slate-600">
                      {formatInt(conv.messageCount)} msgs
                    </span>
                    <span className="text-slate-600">
                      {formatInt(conv.totalTokens)} tok
                    </span>
                    <span className="font-semibold text-slate-900 min-w-[78px] text-right">
                      {formatUsd(primaryCost)}
                    </span>
                  </div>
                </button>

                {isExpanded && (
                  <div className="border-t border-slate-100 bg-slate-50/50 overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 text-[11px] font-medium text-slate-500">
                          <th className="py-2 pl-11 pr-3 w-10">#</th>
                          <th className="py-2 px-3 whitespace-nowrap">Role</th>
                          <th className="py-2 px-3 whitespace-nowrap">Model</th>
                          <th className="py-2 px-3 text-right whitespace-nowrap">
                            Est. Tokens
                          </th>
                          <th className="py-2 px-3 text-right whitespace-nowrap">
                            Direct Cost
                          </th>
                          <th className="py-2 px-3 whitespace-nowrap">Prompt Purpose</th>
                          <th className="py-2 pl-3 pr-5">Message</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200/70 text-xs">
                        {conv.messages.map((msg, idx) => {
                          const msgKey = `${conv.id}:${msg.id}:${idx}`;
                          const showFull = expandedMessageIds.has(msgKey);
                          const isLong = msg.content.length > 100 || msg.content.includes('\n');

                          return (
                            <tr
                              key={msgKey}
                              className="align-top hover:bg-white/80 transition-colors"
                            >
                              <td className="py-2.5 pl-11 pr-3 font-mono tabular-nums text-slate-400">
                                {idx + 1}
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap">
                                <span
                                  className={`font-medium capitalize ${
                                    msg.role === 'user'
                                      ? 'text-blue-700'
                                      : msg.role === 'assistant'
                                        ? 'text-slate-900'
                                        : 'text-slate-500'
                                  }`}
                                >
                                  {msg.role}
                                </span>
                              </td>
                              <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                                {msg.model}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                                {formatInt(msg.tokenEstimate.totalTokens)}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                                {formatUsd(msg.directCostUsd)}
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap">
                                {msg.classification ? (
                                  <span className="text-slate-700">
                                    {msg.classification.label}{' '}
                                    <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                                      ({Math.round(msg.classification.confidence * 100)}%)
                                    </span>
                                  </span>
                                ) : (
                                  <span className="text-slate-400">—</span>
                                )}
                              </td>
                              <td className="py-2.5 pl-3 pr-5 max-w-md">
                                {showFull ? (
                                  <pre className="whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed text-slate-700 bg-white border border-slate-200 rounded p-2.5">
                                    {msg.content}
                                  </pre>
                                ) : (
                                  <p className="text-slate-700 leading-relaxed">
                                    {msg.excerpt}
                                  </p>
                                )}
                                {isLong && (
                                  <button
                                    type="button"
                                    onClick={() => toggleMessageFullText(msgKey)}
                                    className="mt-1 text-[11px] font-medium text-blue-700 hover:text-blue-900 cursor-pointer"
                                  >
                                    {showFull ? 'Collapse message' : 'Show full text'}
                                  </button>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            );
          })}
          {filteredConversations.length > visibleConversations.length && (
            <div className="px-5 py-3.5 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
              <span className="tabular-nums">
                Showing {formatInt(visibleConversations.length)} of{' '}
                {formatInt(filteredConversations.length)} matching conversations
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
                  className="px-3 py-1.5 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-medium cursor-pointer whitespace-nowrap"
                >
                  Show {Math.min(PAGE_SIZE, filteredConversations.length - visibleConversations.length)} more
                </button>
                {filteredConversations.length <= 500 && (
                  <button
                    type="button"
                    onClick={() => setVisibleCount(filteredConversations.length)}
                    className="px-3 py-1.5 rounded-md text-slate-600 hover:text-slate-900 font-medium cursor-pointer whitespace-nowrap"
                  >
                    Show all
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
