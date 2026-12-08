export type MessageRole = 'system' | 'user' | 'assistant' | 'tool';

export type InputFormat = 'jsonl' | 'json' | 'csv' | 'tsv' | 'text';

export type ReportFormat = 'md' | 'json' | 'csv' | 'txt';

export type BillingMode = 'direct' | 'cumulative';

export type SegmentationReason =
  | 'explicit_id'
  | 'inactivity_gap'
  | 'user_change'
  | 'system_reset'
  | 'delimiter'
  | 'single_stream';

export type PromptCategory =
  | 'code_generation'
  | 'debugging_troubleshooting'
  | 'code_review_refactoring'
  | 'writing_editing'
  | 'summarization_extraction'
  | 'analysis_research'
  | 'explanation_learning'
  | 'brainstorming_ideation'
  | 'translation_localization'
  | 'data_math'
  | 'planning_workflow'
  | 'general_chat';

export interface RawMessage {
  id: string;
  index: number;
  timestamp?: Date;
  conversationId?: string;
  userId?: string;
  model?: string;
  role: MessageRole;
  content: string;
  reportedTokens?: number;
  sourceLine?: number;
  precededByDelimiter?: boolean;
}

export interface ParseResult {
  format: InputFormat;
  messages: RawMessage[];
  warnings: string[];
}

export interface ModelPricing {
  modelKey: string;
  displayName: string;
  provider: string;
  inputPerMillionUsd: number;
  outputPerMillionUsd: number;
  isFallback?: boolean;
}

export interface PricingOverrideMap {
  [modelName: string]: {
    displayName?: string;
    provider?: string;
    inputPerMillionUsd: number;
    outputPerMillionUsd: number;
  };
}

export interface TokenEstimate {
  contentTokens: number;
  framingTokens: number;
  totalTokens: number;
  reportedTokens?: number;
}

export interface PromptClassification {
  category: PromptCategory;
  label: string;
  confidence: number;
  secondaryCategory?: PromptCategory;
  matchedSignals: string[];
  inheritedFromPrevious?: boolean;
}

export interface AnalyzedMessage {
  id: string;
  index: number;
  timestamp?: string;
  role: MessageRole;
  model: string;
  resolvedModelKey: string;
  usedFallbackPricing: boolean;
  userId?: string;
  content: string;
  excerpt: string;
  charCount: number;
  wordCount: number;
  tokenEstimate: TokenEstimate;
  billingDirection: 'input' | 'output';
  directCostUsd: number;
  cumulativeContextTokens?: number;
  cumulativeTurnCostUsd?: number;
  classification?: PromptClassification;
}

export interface AnalyzedConversation {
  id: string;
  segmentationReason: SegmentationReason;
  startedAt?: string;
  endedAt?: string;
  durationMs?: number;
  userIds: string[];
  modelsUsed: string[];
  messageCount: number;
  promptCount: number;
  assistantMessageCount: number;
  dominantCategory: PromptCategory;
  dominantCategoryLabel: string;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  directCostUsd: number;
  cumulativeInputTokens: number;
  cumulativeCostUsd: number;
  messages: AnalyzedMessage[];
}

export interface ModelBreakdownRow {
  modelKey: string;
  displayName: string;
  provider: string;
  isFallback: boolean;
  inputRatePerMillionUsd: number;
  outputRatePerMillionUsd: number;
  messageCount: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  directCostUsd: number;
  cumulativeCostUsd: number;
}

export interface CategoryBreakdownRow {
  category: PromptCategory;
  label: string;
  promptCount: number;
  sharePercent: number;
  promptTokens: number;
  responseTokens: number;
  totalTokens: number;
  directCostUsd: number;
  avgConfidence: number;
}

export interface AnalysisSummary {
  totalConversations: number;
  totalMessages: number;
  totalPrompts: number;
  totalAssistantMessages: number;
  totalSystemMessages: number;
  totalToolMessages: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalTokens: number;
  totalDirectCostUsd: number;
  totalCumulativeInputTokens: number;
  totalCumulativeCostUsd: number;
  activeBillingMode: BillingMode;
  activeTotalCostUsd: number;
  avgMessagesPerConversation: number;
  avgTokensPerConversation: number;
  avgCostPerConversationUsd: number;
  dateRange?: {
    earliest: string;
    latest: string;
  };
}

export interface AnalysisReport {
  generatedAt: string;
  inputFile: string;
  detectedFormat: InputFormat;
  options: {
    gapMinutes: number;
    defaultModel: string;
    billingMode: BillingMode;
  };
  summary: AnalysisSummary;
  byModel: ModelBreakdownRow[];
  byCategory: CategoryBreakdownRow[];
  conversations: AnalyzedConversation[];
  warnings: string[];
}

export interface AnalyzeOptions {
  inputFile: string;
  gapMinutes?: number;
  defaultModel?: string;
  billingMode?: BillingMode;
  pricingOverrides?: PricingOverrideMap;
  inputFormat?: InputFormat;
}
