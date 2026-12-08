import type { ModelPricing, PricingOverrideMap } from './types.ts';

// Reference API list pricing (USD per 1,000,000 tokens).
// Users can override or extend via --pricing-file.
export const BUILTIN_MODEL_PRICING: ModelPricing[] = [
  // OpenAI
  {
    modelKey: 'gpt-4o',
    displayName: 'GPT-4o',
    provider: 'OpenAI',
    inputPerMillionUsd: 2.5,
    outputPerMillionUsd: 10.0,
  },
  {
    modelKey: 'gpt-4o-mini',
    displayName: 'GPT-4o mini',
    provider: 'OpenAI',
    inputPerMillionUsd: 0.15,
    outputPerMillionUsd: 0.6,
  },
  {
    modelKey: 'gpt-4.1',
    displayName: 'GPT-4.1',
    provider: 'OpenAI',
    inputPerMillionUsd: 2.0,
    outputPerMillionUsd: 8.0,
  },
  {
    modelKey: 'gpt-4.1-mini',
    displayName: 'GPT-4.1 mini',
    provider: 'OpenAI',
    inputPerMillionUsd: 0.4,
    outputPerMillionUsd: 1.6,
  },
  {
    modelKey: 'gpt-4.1-nano',
    displayName: 'GPT-4.1 nano',
    provider: 'OpenAI',
    inputPerMillionUsd: 0.1,
    outputPerMillionUsd: 0.4,
  },
  {
    modelKey: 'o1',
    displayName: 'OpenAI o1',
    provider: 'OpenAI',
    inputPerMillionUsd: 15.0,
    outputPerMillionUsd: 60.0,
  },
  {
    modelKey: 'o3-mini',
    displayName: 'OpenAI o3-mini',
    provider: 'OpenAI',
    inputPerMillionUsd: 1.1,
    outputPerMillionUsd: 4.4,
  },
  {
    modelKey: 'gpt-3.5-turbo',
    displayName: 'GPT-3.5 Turbo',
    provider: 'OpenAI',
    inputPerMillionUsd: 0.5,
    outputPerMillionUsd: 1.5,
  },

  // Anthropic
  {
    modelKey: 'claude-3.5-sonnet',
    displayName: 'Claude 3.5 Sonnet',
    provider: 'Anthropic',
    inputPerMillionUsd: 3.0,
    outputPerMillionUsd: 15.0,
  },
  {
    modelKey: 'claude-3.7-sonnet',
    displayName: 'Claude 3.7 Sonnet',
    provider: 'Anthropic',
    inputPerMillionUsd: 3.0,
    outputPerMillionUsd: 15.0,
  },
  {
    modelKey: 'claude-sonnet-4',
    displayName: 'Claude Sonnet 4',
    provider: 'Anthropic',
    inputPerMillionUsd: 3.0,
    outputPerMillionUsd: 15.0,
  },
  {
    modelKey: 'claude-3.5-haiku',
    displayName: 'Claude 3.5 Haiku',
    provider: 'Anthropic',
    inputPerMillionUsd: 0.8,
    outputPerMillionUsd: 4.0,
  },
  {
    modelKey: 'claude-3-opus',
    displayName: 'Claude 3 Opus',
    provider: 'Anthropic',
    inputPerMillionUsd: 15.0,
    outputPerMillionUsd: 75.0,
  },
  {
    modelKey: 'claude-opus-4',
    displayName: 'Claude Opus 4',
    provider: 'Anthropic',
    inputPerMillionUsd: 15.0,
    outputPerMillionUsd: 75.0,
  },

  // Google Gemini
  {
    modelKey: 'gemini-2.5-pro',
    displayName: 'Gemini 2.5 Pro',
    provider: 'Google',
    inputPerMillionUsd: 1.25,
    outputPerMillionUsd: 10.0,
  },
  {
    modelKey: 'gemini-2.5-flash',
    displayName: 'Gemini 2.5 Flash',
    provider: 'Google',
    inputPerMillionUsd: 0.3,
    outputPerMillionUsd: 2.5,
  },
  {
    modelKey: 'gemini-2.0-flash',
    displayName: 'Gemini 2.0 Flash',
    provider: 'Google',
    inputPerMillionUsd: 0.1,
    outputPerMillionUsd: 0.4,
  },
  {
    modelKey: 'gemini-1.5-pro',
    displayName: 'Gemini 1.5 Pro',
    provider: 'Google',
    inputPerMillionUsd: 1.25,
    outputPerMillionUsd: 5.0,
  },
  {
    modelKey: 'gemini-1.5-flash',
    displayName: 'Gemini 1.5 Flash',
    provider: 'Google',
    inputPerMillionUsd: 0.075,
    outputPerMillionUsd: 0.3,
  },

  // Open-weight / Other hosted APIs
  {
    modelKey: 'deepseek-chat',
    displayName: 'DeepSeek Chat',
    provider: 'DeepSeek',
    inputPerMillionUsd: 0.27,
    outputPerMillionUsd: 1.1,
  },
  {
    modelKey: 'deepseek-reasoner',
    displayName: 'DeepSeek Reasoner',
    provider: 'DeepSeek',
    inputPerMillionUsd: 0.55,
    outputPerMillionUsd: 2.19,
  },
  {
    modelKey: 'llama-3.3-70b',
    displayName: 'Llama 3.3 70B',
    provider: 'Meta (Hosted)',
    inputPerMillionUsd: 0.6,
    outputPerMillionUsd: 0.6,
  },
  {
    modelKey: 'mistral-large',
    displayName: 'Mistral Large',
    provider: 'Mistral',
    inputPerMillionUsd: 2.0,
    outputPerMillionUsd: 6.0,
  },
];

export const FALLBACK_PRICING: Omit<ModelPricing, 'modelKey' | 'displayName'> = {
  provider: 'Unknown (Fallback Rate)',
  inputPerMillionUsd: 2.0,
  outputPerMillionUsd: 8.0,
  isFallback: true,
};

function normalizeModelId(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^(?:openai|anthropic|google|models|meta|deepseek|mistral)\//, '')
    .replace(/_/g, '-')
    .replace(/(\d)-(\d)/g, '$1.$2');
}

export function resolveModelPricing(
  rawModel: string,
  overrides?: PricingOverrideMap,
): ModelPricing {
  const cleaned = rawModel.trim();
  const normalized = normalizeModelId(cleaned);

  // 1. Check user-provided overrides first (exact or prefix match)
  if (overrides) {
    const overrideEntries = Object.entries(overrides).map(([key, value]) => ({
      key,
      normKey: normalizeModelId(key),
      value,
    }));

    overrideEntries.sort((a, b) => b.normKey.length - a.normKey.length);

    for (const entry of overrideEntries) {
      if (normalized === entry.normKey || normalized.startsWith(`${entry.normKey}-`)) {
        return {
          modelKey: entry.key,
          displayName: entry.value.displayName ?? entry.key,
          provider: entry.value.provider ?? 'Custom',
          inputPerMillionUsd: entry.value.inputPerMillionUsd,
          outputPerMillionUsd: entry.value.outputPerMillionUsd,
          isFallback: false,
        };
      }
    }
  }

  // 2. Match built-in catalog (longest key first so gpt-4o-mini wins over gpt-4o)
  const sortedCatalog = [...BUILTIN_MODEL_PRICING].sort(
    (a, b) => b.modelKey.length - a.modelKey.length,
  );

  for (const item of sortedCatalog) {
    const normKey = normalizeModelId(item.modelKey);
    if (
      normalized === normKey ||
      normalized.startsWith(`${normKey}-`) ||
      normalized.startsWith(`${normKey}:`) ||
      normalized.startsWith(`${normKey}@`)
    ) {
      return { ...item, isFallback: false };
    }
  }

  // 3. Fallback rate for unrecognized models
  return {
    modelKey: cleaned || 'unknown',
    displayName: cleaned || 'Unknown Model',
    ...FALLBACK_PRICING,
  };
}

export function calculateTokenCostUsd(tokens: number, ratePerMillionUsd: number): number {
  if (tokens <= 0 || ratePerMillionUsd <= 0) return 0;
  return (tokens / 1_000_000) * ratePerMillionUsd;
}
