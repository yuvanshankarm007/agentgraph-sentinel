import type { NetworkDefinition } from './types';

export interface EfficiencySuggestion {
  id: string;
  impact: 'HIGH' | 'MEDIUM' | 'LOW';
  title: string;
  detail: string;
}

export interface EfficiencyReport {
  grade: 'A+' | 'A' | 'B' | 'C';
  estimatedTokensPerRun: number;
  estimatedCostPer1kRunsUsd: number;
  maxDepth: number;
  orphanAgents: string[];
  hasFallbackModel: boolean;
  suggestions: EfficiencySuggestion[];
}

const EXPENSIVE_MODELS = new Set(['gpt-4o', 'gpt-4.1', 'o3', 'claude-3-5-sonnet', 'gemini-2.5-pro']);

export function analyzeNetworkEfficiency(
  network: NetworkDefinition,
  frontMan: string
): EfficiencyReport {
  const tools = network.tools ?? [];
  const agentMap = new Map(tools.map((t) => [t.name, t]));
  const suggestions: EfficiencySuggestion[] = [];

  // 1. Reachability & max depth from front_man
  const visited = new Set<string>();
  let maxDepth = 0;
  const walk = (id: string, depth: number) => {
    if (visited.has(id) || depth > 12) return;
    visited.add(id);
    if (depth > maxDepth) maxDepth = depth;
    const ag = agentMap.get(id);
    for (const ref of ag?.tools ?? []) {
      if (typeof ref === 'string' && agentMap.has(ref)) {
        walk(ref, depth + 1);
      }
    }
  };
  if (agentMap.has(frontMan)) walk(frontMan, 0);

  const orphanAgents = tools.map((t) => t.name).filter((name) => !visited.has(name));
  if (orphanAgents.length > 0) {
    suggestions.push({
      id: 'ORPHAN_AGENTS',
      impact: 'HIGH',
      title: `${orphanAgents.length} unreachable orphan agent(s): ${orphanAgents.join(', ')}`,
      detail: 'Unreachable agents bloat manifest size and confuse model tool schemas without ever executing.',
    });
  }

  // 2. Token footprint & prompt bloat check
  let totalChars = 0;
  let hasBloatedInstructions = false;
  let expensiveLeafCount = 0;

  for (const ag of tools) {
    const instr = ag.instructions || '';
    const desc = ag.function?.description || '';
    totalChars += instr.length + desc.length + 120;
    if (/\s{3,}|\n{3,}/.test(instr) || instr.length > 900) {
      hasBloatedInstructions = true;
    }
    const agModel = ag.llm_config?.model_name;
    if (agModel && EXPENSIVE_MODELS.has(agModel) && ag.name !== frontMan) {
      expensiveLeafCount += 1;
    }
  }

  const rootModel = network.llm_config?.model_name || 'gpt-4o-mini';
  if (EXPENSIVE_MODELS.has(rootModel) || expensiveLeafCount > 0) {
    suggestions.push({
      id: 'EXPENSIVE_MODEL',
      impact: 'HIGH',
      title: `Heavy default model "${rootModel}" increases latency & cost`,
      detail: 'Routing to alibaba/qwen3.8-flash or gpt-4o-mini reduces inference cost by ~80% on browser tool calls.',
    });
  }

  if (hasBloatedInstructions) {
    suggestions.push({
      id: 'PROMPT_BLOAT',
      impact: 'MEDIUM',
      title: 'Verbose or whitespace-heavy agent instructions',
      detail: 'Compacting whitespace and trimming redundant lines shrinks per-turn input tokens.',
    });
  }

  const hasFallbackModel = Boolean(network.llm_config?.fallbacks && network.llm_config.fallbacks.length > 0);
  if (!hasFallbackModel) {
    suggestions.push({
      id: 'MISSING_FALLBACK',
      impact: 'MEDIUM',
      title: 'No fallback LLM configured',
      detail: 'Add llm_config.fallbacks so a provider rate-limit degrades gracefully instead of failing the run.',
    });
  }

  const estimatedTokensPerRun = Math.max(150, Math.round(totalChars / 3.6) + tools.length * 95);
  const perMillionRate = EXPENSIVE_MODELS.has(rootModel) ? 5.0 : 0.45;
  const estimatedCostPer1kRunsUsd = Number(
    ((estimatedTokensPerRun * 1000 * perMillionRate) / 1_000_000).toFixed(2)
  );

  let score = 100;
  for (const s of suggestions) {
    score -= s.impact === 'HIGH' ? 18 : s.impact === 'MEDIUM' ? 10 : 5;
  }
  const grade: EfficiencyReport['grade'] =
    score >= 92 ? 'A+' : score >= 80 ? 'A' : score >= 65 ? 'B' : 'C';

  return {
    grade,
    estimatedTokensPerRun,
    estimatedCostPer1kRunsUsd,
    maxDepth,
    orphanAgents,
    hasFallbackModel,
    suggestions,
  };
}

export function optimizeNetworkEfficiency(
  source: NetworkDefinition,
  frontMan: string
): { network: NetworkDefinition; summary: string[] } {
  const net = structuredClone(source);
  const summary: string[] = [];
  const report = analyzeNetworkEfficiency(net, frontMan);

  // 1. Prune unreachable orphan agents
  if (report.orphanAgents.length > 0) {
    const orphanSet = new Set(report.orphanAgents);
    net.tools = (net.tools ?? []).filter((t) => !orphanSet.has(t.name));
    summary.push(`Removed ${report.orphanAgents.length} unreachable orphan agent(s)`);
  }

  // 2. Optimize heavy models and add resilient fallback chain
  const rootModel = net.llm_config?.model_name;
  if (!rootModel || EXPENSIVE_MODELS.has(rootModel)) {
    net.llm_config = {
      ...(net.llm_config ?? {}),
      model_name: 'alibaba/qwen3.8-flash',
      fallbacks: [{ model_name: 'gpt-4o-mini' }],
    };
    summary.push('Set primary model to alibaba/qwen3.8-flash with gpt-4o-mini fallback');
  } else if (!net.llm_config?.fallbacks || net.llm_config.fallbacks.length === 0) {
    net.llm_config = {
      ...(net.llm_config ?? {}),
      fallbacks: [
        {
          model_name:
            rootModel === 'alibaba/qwen3.8-flash' ? 'gpt-4o-mini' : 'alibaba/qwen3.8-flash',
        },
      ],
    };
    summary.push('Added resilient llm_config.fallbacks chain');
  }

  // 3. Compact instruction whitespace & downshift heavy leaf models
  let trimmedChars = 0;
  for (const ag of net.tools ?? []) {
    if (ag.instructions) {
      const compacted = ag.instructions
        .replace(/[ \t]+/g, ' ')
        .replace(/\n{2,}/g, '\n')
        .trim();
      if (compacted.length < ag.instructions.length) {
        trimmedChars += ag.instructions.length - compacted.length;
        ag.instructions = compacted;
      }
    }
    if (ag.llm_config?.model_name && EXPENSIVE_MODELS.has(ag.llm_config.model_name) && ag.name !== frontMan) {
      ag.llm_config.model_name = 'alibaba/qwen3.8-flash';
      summary.push(`Downshifted leaf "${ag.name}" to fast flash model`);
    }
  }
  if (trimmedChars > 0) {
    summary.push(`Compacted ${trimmedChars} redundant prompt characters`);
  }

  return { network: net, summary };
}
