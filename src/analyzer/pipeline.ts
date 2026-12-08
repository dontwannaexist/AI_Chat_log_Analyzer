import { CATEGORY_LABELS, classifyPrompt } from './classifier.ts';
import { parseChatLog } from './parser.ts';
import { calculateTokenCostUsd, resolveModelPricing } from './pricing.ts';
import { segmentIntoConversations } from './segmenter.ts';
import { countWords, estimateMessageTokens, makeExcerpt } from './tokenizer.ts';
import type {
  AnalysisReport,
  AnalyzedConversation,
  AnalyzedMessage,
  AnalyzeOptions,
  BillingMode,
  CategoryBreakdownRow,
  ModelBreakdownRow,
  PromptCategory,
} from './types.ts';

const CONVERSATION_PRIMING_TOKENS = 3;

export function analyzeChatLog(
  rawContent: string,
  options: AnalyzeOptions,
): AnalysisReport {
  const gapMinutes = options.gapMinutes ?? 30;
  const defaultModel = options.defaultModel ?? 'gpt-4o';
  const billingMode: BillingMode = options.billingMode ?? 'direct';

  const parsed = parseChatLog(rawContent, options.inputFile, options.inputFormat);
  const warnings = [...parsed.warnings];
  const segmented = segmentIntoConversations(parsed.messages, { gapMinutes });

  const fallbackModelsSeen = new Set<string>();
  const modelAgg = new Map<
    string,
    {
      modelKey: string;
      displayName: string;
      provider: string;
      isFallback: boolean;
      inputRatePerMillionUsd: number;
      outputRatePerMillionUsd: number;
      messageCount: number;
      inputTokens: number;
      outputTokens: number;
      directCostUsd: number;
      cumulativeCostUsd: number;
    }
  >();

  const categoryAgg = new Map<
    PromptCategory,
    {
      promptCount: number;
      promptTokens: number;
      responseTokens: number;
      directCostUsd: number;
      confidenceSum: number;
    }
  >();

  const analyzedConversations: AnalyzedConversation[] = [];
  let earliestMs: number | undefined;
  let latestMs: number | undefined;

  for (const seg of segmented) {
    // Use first explicitly specified model in the conversation as fallback for turns omitting model
    const conversationDefaultModel =
      seg.messages.find((m) => m.model && m.model.trim().length > 0)?.model ?? defaultModel;

    const analyzedMessages: AnalyzedMessage[] = [];
    const modelsInConv = new Set<string>();
    const usersInConv = new Set<string>();
    const categoryCounts = new Map<PromptCategory, number>();

    let convInputTokens = 0;
    let convOutputTokens = 0;
    let convDirectCostUsd = 0;
    let convCumulativeInputTokens = 0;
    let convCumulativeCostUsd = 0;
    let runningContextTokens = 0;
    let pendingUnansweredInputTokens = 0;
    let pendingUnansweredModel = conversationDefaultModel;

    let previousUserCategory: PromptCategory | undefined;
    let activeTurnCategory: PromptCategory | undefined;

    for (const msg of seg.messages) {
      const effectiveModel = msg.model?.trim() || conversationDefaultModel;
      const pricing = resolveModelPricing(effectiveModel, options.pricingOverrides);
      if (pricing.isFallback) {
        fallbackModelsSeen.add(effectiveModel);
      }

      modelsInConv.add(pricing.displayName);
      if (msg.userId) usersInConv.add(msg.userId);

      if (msg.timestamp) {
        const ms = msg.timestamp.getTime();
        if (earliestMs === undefined || ms < earliestMs) earliestMs = ms;
        if (latestMs === undefined || ms > latestMs) latestMs = ms;
      }

      const tokenEstimate = estimateMessageTokens(msg.content, msg.reportedTokens);
      const billingDirection = msg.role === 'assistant' ? 'output' : 'input';
      const rate =
        billingDirection === 'output'
          ? pricing.outputPerMillionUsd
          : pricing.inputPerMillionUsd;
      const directCostUsd = calculateTokenCostUsd(tokenEstimate.totalTokens, rate);

      let classification = undefined;
      if (msg.role === 'user') {
        classification = classifyPrompt(msg.content, previousUserCategory);
        previousUserCategory = classification.category;
        activeTurnCategory = classification.category;
        categoryCounts.set(
          classification.category,
          (categoryCounts.get(classification.category) ?? 0) + 1,
        );

        const catBucket = categoryAgg.get(classification.category) ?? {
          promptCount: 0,
          promptTokens: 0,
          responseTokens: 0,
          directCostUsd: 0,
          confidenceSum: 0,
        };
        catBucket.promptCount += 1;
        catBucket.promptTokens += tokenEstimate.totalTokens;
        catBucket.directCostUsd += directCostUsd;
        catBucket.confidenceSum += classification.confidence;
        categoryAgg.set(classification.category, catBucket);
      } else if (msg.role === 'assistant' && activeTurnCategory) {
        const catBucket = categoryAgg.get(activeTurnCategory);
        if (catBucket) {
          catBucket.responseTokens += tokenEstimate.totalTokens;
          catBucket.directCostUsd += directCostUsd;
        }
      }

      // Accumulate model breakdown
      let modelBucket = modelAgg.get(pricing.modelKey);
      if (!modelBucket) {
        modelBucket = {
          modelKey: pricing.modelKey,
          displayName: pricing.displayName,
          provider: pricing.provider,
          isFallback: Boolean(pricing.isFallback),
          inputRatePerMillionUsd: pricing.inputPerMillionUsd,
          outputRatePerMillionUsd: pricing.outputPerMillionUsd,
          messageCount: 0,
          inputTokens: 0,
          outputTokens: 0,
          directCostUsd: 0,
          cumulativeCostUsd: 0,
        };
        modelAgg.set(pricing.modelKey, modelBucket);
      }
      modelBucket.messageCount += 1;
      modelBucket.directCostUsd += directCostUsd;

      let cumulativeContextTokens: number | undefined;
      let cumulativeTurnCostUsd: number | undefined;

      if (billingDirection === 'input') {
        convInputTokens += tokenEstimate.totalTokens;
        modelBucket.inputTokens += tokenEstimate.totalTokens;
        runningContextTokens += tokenEstimate.totalTokens;
        pendingUnansweredInputTokens += tokenEstimate.totalTokens;
        pendingUnansweredModel = effectiveModel;
      } else {
        convOutputTokens += tokenEstimate.totalTokens;
        modelBucket.outputTokens += tokenEstimate.totalTokens;

        // Realistic multi-turn API call: full prior conversation context is sent as input
        const turnInputTokens = runningContextTokens + CONVERSATION_PRIMING_TOKENS;
        const turnInputCost = calculateTokenCostUsd(
          turnInputTokens,
          pricing.inputPerMillionUsd,
        );
        const turnOutputCost = calculateTokenCostUsd(
          tokenEstimate.totalTokens,
          pricing.outputPerMillionUsd,
        );
        cumulativeContextTokens = turnInputTokens;
        cumulativeTurnCostUsd = turnInputCost + turnOutputCost;

        convCumulativeInputTokens += turnInputTokens;
        convCumulativeCostUsd += cumulativeTurnCostUsd;
        modelBucket.cumulativeCostUsd += cumulativeTurnCostUsd;

        runningContextTokens += tokenEstimate.totalTokens;
        pendingUnansweredInputTokens = 0;
      }

      convDirectCostUsd += directCostUsd;

      analyzedMessages.push({
        id: msg.id,
        index: msg.index,
        timestamp: msg.timestamp?.toISOString(),
        role: msg.role,
        model: effectiveModel,
        resolvedModelKey: pricing.modelKey,
        usedFallbackPricing: Boolean(pricing.isFallback),
        userId: msg.userId,
        content: msg.content,
        excerpt: makeExcerpt(msg.content),
        charCount: msg.content.length,
        wordCount: countWords(msg.content),
        tokenEstimate,
        billingDirection,
        directCostUsd,
        ...(cumulativeContextTokens !== undefined ? { cumulativeContextTokens } : {}),
        ...(cumulativeTurnCostUsd !== undefined ? { cumulativeTurnCostUsd } : {}),
        ...(classification ? { classification } : {}),
      });
    }

    // Account for trailing unanswered user prompt in cumulative cost
    if (pendingUnansweredInputTokens > 0) {
      const pricing = resolveModelPricing(pendingUnansweredModel, options.pricingOverrides);
      const trailingCost = calculateTokenCostUsd(
        pendingUnansweredInputTokens,
        pricing.inputPerMillionUsd,
      );
      convCumulativeInputTokens += pendingUnansweredInputTokens;
      convCumulativeCostUsd += trailingCost;
      const modelBucket = modelAgg.get(pricing.modelKey);
      if (modelBucket) {
        modelBucket.cumulativeCostUsd += trailingCost;
      }
    }

    const timestamps = seg.messages
      .map((m) => m.timestamp?.getTime())
      .filter((t): t is number => t !== undefined);
    const startedAt =
      timestamps.length > 0 ? new Date(Math.min(...timestamps)).toISOString() : undefined;
    const endedAt =
      timestamps.length > 0 ? new Date(Math.max(...timestamps)).toISOString() : undefined;
    const durationMs =
      timestamps.length >= 2
        ? Math.max(...timestamps) - Math.min(...timestamps)
        : timestamps.length === 1
          ? 0
          : undefined;

    const dominantCategory = pickDominantCategory(categoryCounts);
    const promptCount = analyzedMessages.filter((m) => m.role === 'user').length;
    const assistantMessageCount = analyzedMessages.filter(
      (m) => m.role === 'assistant',
    ).length;

    analyzedConversations.push({
      id: seg.id,
      segmentationReason: seg.segmentationReason,
      startedAt,
      endedAt,
      durationMs,
      userIds: [...usersInConv],
      modelsUsed: [...modelsInConv],
      messageCount: analyzedMessages.length,
      promptCount,
      assistantMessageCount,
      dominantCategory,
      dominantCategoryLabel: CATEGORY_LABELS[dominantCategory],
      inputTokens: convInputTokens,
      outputTokens: convOutputTokens,
      totalTokens: convInputTokens + convOutputTokens,
      directCostUsd: convDirectCostUsd,
      cumulativeInputTokens: convCumulativeInputTokens,
      cumulativeCostUsd: convCumulativeCostUsd,
      messages: analyzedMessages,
    });
  }

  if (fallbackModelsSeen.size > 0) {
    warnings.push(
      `Used fallback pricing ($2.00 input / $8.00 output per 1M tokens) for unrecognized model(s): ${[
        ...fallbackModelsSeen,
      ].join(', ')}. Pass --pricing-file to customize rates.`,
    );
  }

  const byModel: ModelBreakdownRow[] = [...modelAgg.values()]
    .map((row) => ({
      ...row,
      totalTokens: row.inputTokens + row.outputTokens,
    }))
    .sort((a, b) => b.directCostUsd - a.directCostUsd || b.totalTokens - a.totalTokens);

  const totalPrompts = analyzedConversations.reduce((acc, c) => acc + c.promptCount, 0);
  const byCategory: CategoryBreakdownRow[] = [...categoryAgg.entries()]
    .map(([category, bucket]) => ({
      category,
      label: CATEGORY_LABELS[category],
      promptCount: bucket.promptCount,
      sharePercent:
        totalPrompts > 0
          ? Number(((bucket.promptCount / totalPrompts) * 100).toFixed(1))
          : 0,
      promptTokens: bucket.promptTokens,
      responseTokens: bucket.responseTokens,
      totalTokens: bucket.promptTokens + bucket.responseTokens,
      directCostUsd: bucket.directCostUsd,
      avgConfidence:
        bucket.promptCount > 0
          ? Number((bucket.confidenceSum / bucket.promptCount).toFixed(2))
          : 0,
    }))
    .sort((a, b) => b.promptCount - a.promptCount || b.directCostUsd - a.directCostUsd);

  const allMessages = analyzedConversations.flatMap((c) => c.messages);
  const totalMessages = allMessages.length;
  const totalAssistantMessages = allMessages.filter((m) => m.role === 'assistant').length;
  const totalSystemMessages = allMessages.filter((m) => m.role === 'system').length;
  const totalToolMessages = allMessages.filter((m) => m.role === 'tool').length;

  const totalInputTokens = analyzedConversations.reduce((acc, c) => acc + c.inputTokens, 0);
  const totalOutputTokens = analyzedConversations.reduce((acc, c) => acc + c.outputTokens, 0);
  const totalTokens = totalInputTokens + totalOutputTokens;
  const totalDirectCostUsd = analyzedConversations.reduce(
    (acc, c) => acc + c.directCostUsd,
    0,
  );
  const totalCumulativeInputTokens = analyzedConversations.reduce(
    (acc, c) => acc + c.cumulativeInputTokens,
    0,
  );
  const totalCumulativeCostUsd = analyzedConversations.reduce(
    (acc, c) => acc + c.cumulativeCostUsd,
    0,
  );
  const activeTotalCostUsd =
    billingMode === 'cumulative' ? totalCumulativeCostUsd : totalDirectCostUsd;

  const totalConversations = analyzedConversations.length;

  return {
    generatedAt: new Date().toISOString(),
    inputFile: options.inputFile,
    detectedFormat: parsed.format,
    options: {
      gapMinutes,
      defaultModel,
      billingMode,
    },
    summary: {
      totalConversations,
      totalMessages,
      totalPrompts,
      totalAssistantMessages,
      totalSystemMessages,
      totalToolMessages,
      totalInputTokens,
      totalOutputTokens,
      totalTokens,
      totalDirectCostUsd,
      totalCumulativeInputTokens,
      totalCumulativeCostUsd,
      activeBillingMode: billingMode,
      activeTotalCostUsd,
      avgMessagesPerConversation:
        totalConversations > 0
          ? Number((totalMessages / totalConversations).toFixed(2))
          : 0,
      avgTokensPerConversation:
        totalConversations > 0 ? Math.round(totalTokens / totalConversations) : 0,
      avgCostPerConversationUsd:
        totalConversations > 0 ? activeTotalCostUsd / totalConversations : 0,
      ...(earliestMs !== undefined && latestMs !== undefined
        ? {
            dateRange: {
              earliest: new Date(earliestMs).toISOString(),
              latest: new Date(latestMs).toISOString(),
            },
          }
        : {}),
    },
    byModel,
    byCategory,
    conversations: analyzedConversations,
    warnings,
  };
}

function pickDominantCategory(counts: Map<PromptCategory, number>): PromptCategory {
  if (counts.size === 0) return 'general_chat';

  const nonGeneral = [...counts.entries()]
    .filter(([cat]) => cat !== 'general_chat')
    .sort((a, b) => b[1] - a[1]);

  if (nonGeneral.length > 0) {
    return nonGeneral[0][0];
  }

  return 'general_chat';
}
