export type Currency = 'USD' | 'BRL';

export type AiCost = {
  currency: Currency;
  base: number;
  tax: number;
  total: number;
};

export type ModelUsageRow = {
  model: string;
  calls: number;
  promptTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  totalTokens: number;
  cost: AiCost;
};

export type AiUsage = {
  day: string;
  globalTokens: number;
  globalBudget: number;
  brandSlug?: string;
  brandTokens?: number;
  brandBudget: number;
  models: ModelUsageRow[];
  cost: AiCost;
  currency: Currency;
  taxRate: number;
};

export type AiBilling = {
  brandSlug?: string;
  month: string;
  availableMonths: string[];
  models: ModelUsageRow[];
  totals: {
    calls: number;
    promptTokens: number;
    outputTokens: number;
    thinkingTokens: number;
    totalTokens: number;
    cost: AiCost;
  };
  currency: Currency;
  taxRate: number;
  prices: Record<string, { input: number; output: number }>;
};
