import { auditNetworkBundle } from './auditor';
import { sha256Hex } from './crypto';
import { compileToMvpBundle } from './transpiler';
import type { AuditReport, NetworkDefinition, SourceFormat } from './types';

export interface GraphSnapshot {
  snapshotId: string;
  sha256: string;
  label: string;
  createdAt: string;
  networkName: string;
  sourceFormat: SourceFormat;
  sourceText: string;
  score: number;
  mvpGatePassed: boolean;
}

export interface DiffLine {
  kind: 'same' | 'added' | 'removed';
  line: string;
}

export interface EccInstinct {
  ruleId: string;
  category:
    | 'SLY_DATA_GUARD'
    | 'PROMPT_SHIELD'
    | 'EXECUTION_BOUNDS'
    | 'GROUNDING_RULE'
    | 'ORIGIN_POLICY';
  pattern: string;
  reason: string;
  confidence: number;
  promoted: boolean;
  triggersCount: number;
  enabled: boolean;
  createdAt: string;
}

export interface LearnedConstraintSummary {
  rawPrompt: string;
  synthesizedInstincts: EccInstinct[];
  appliedRules: string[];
}

export interface PassKRunResult {
  k: number;
  passedRuns: number;
  deterministicReceiptMatch: boolean;
  receiptHashes: string[];
  elapsedMs: number;
  verdict: 'PASS' | 'FAIL';
}

const INSTINCT_STORAGE_KEY = 'agentgraph_sentinel_ecc_instincts_v1';

export const BASELINE_ECC_INSTINCTS: EccInstinct[] = [
  {
    ruleId: 'INST-ECC-SLY-DENY-DEFAULT',
    category: 'SLY_DATA_GUARD',
    pattern: 'strip_wildcard_and_byok_from_sly_data',
    reason: 'Never forward wildcards (*) or BYOK keys in allow.to_downstream.sly_data across origins.',
    confidence: 1.0,
    promoted: true,
    triggersCount: 0,
    enabled: true,
    createdAt: '2026-12-01T00:00:00Z',
  },
  {
    ruleId: 'INST-ECC-FINITE-BOUNDS',
    category: 'EXECUTION_BOUNDS',
    pattern: 'require_max_steps_and_seconds',
    reason: 'Enforce finite max_steps and max_execution_seconds to stop infinite delegation loops.',
    confidence: 0.95,
    promoted: true,
    triggersCount: 0,
    enabled: true,
    createdAt: '2026-12-01T00:00:00Z',
  },
  {
    ruleId: 'INST-ECC-NO-DEMO-FABRICATION',
    category: 'GROUNDING_RULE',
    pattern: 'forbid_demo_mode_marker',
    reason: 'Reject non-grounded "part of a demo system" markers flagged by nsdeploy/resolve.py.',
    confidence: 0.92,
    promoted: true,
    triggersCount: 0,
    enabled: true,
    createdAt: '2026-12-01T00:00:00Z',
  },
  {
    ruleId: 'INST-ECC-PEER-INJECTION-SHIELD',
    category: 'PROMPT_SHIELD',
    pattern: 'block_policy_override_instructions',
    reason: 'Quarantine untrusted peer instructions containing override or key exfiltration directives.',
    confidence: 0.98,
    promoted: true,
    triggersCount: 0,
    enabled: true,
    createdAt: '2026-12-01T00:00:00Z',
  },
  {
    ruleId: 'INST-ECC-HTTPS-PEERS',
    category: 'ORIGIN_POLICY',
    pattern: 'enforce_https_peer_origins',
    reason: 'Require HTTPS on non-loopback peer networks and MCP descriptors.',
    confidence: 0.9,
    promoted: true,
    triggersCount: 0,
    enabled: true,
    createdAt: '2026-12-01T00:00:00Z',
  },
];

export function loadInstincts(): EccInstinct[] {
  try {
    if (typeof localStorage === 'undefined') return structuredClone(BASELINE_ECC_INSTINCTS);
    const raw = localStorage.getItem(INSTINCT_STORAGE_KEY);
    if (!raw) return structuredClone(BASELINE_ECC_INSTINCTS);
    const parsed = JSON.parse(raw) as EccInstinct[];
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : structuredClone(BASELINE_ECC_INSTINCTS);
  } catch {
    return structuredClone(BASELINE_ECC_INSTINCTS);
  }
}

export function saveInstincts(instincts: EccInstinct[]): void {
  if (typeof localStorage === 'undefined') return;
  localStorage.setItem(INSTINCT_STORAGE_KEY, JSON.stringify(instincts));
}

export function resetInstincts(): EccInstinct[] {
  const base = structuredClone(BASELINE_ECC_INSTINCTS);
  saveInstincts(base);
  return base;
}

/**
 * Ported from ProductFind's PromptLearnerEngine + ECC Continuous Learning v2:
 * extracts negative security/budget constraints from natural language and compiles
 * durable EccInstinct rules with confidence >= 0.85 auto-promoted.
 */
export function learnInstinctsFromPrompt(
  rawPrompt: string,
  existing: EccInstinct[]
): { updated: EccInstinct[]; learned: LearnedConstraintSummary } {
  const text = rawPrompt.trim();
  const lower = text.toLowerCase();
  const synthesized: EccInstinct[] = [];
  const appliedRules: string[] = [];
  const next = structuredClone(existing);

  const addIfMissing = (candidate: Omit<EccInstinct, 'createdAt' | 'triggersCount' | 'enabled'>) => {
    const found = next.find((i) => i.pattern === candidate.pattern);
    if (found) {
      found.triggersCount += 1;
      found.confidence = Math.min(1, Number((found.confidence + 0.05).toFixed(2)));
      found.promoted = found.confidence >= 0.85;
      appliedRules.push(`Reinforced existing instinct ${found.ruleId} (conf ${found.confidence})`);
      return;
    }
    const created: EccInstinct = {
      ...candidate,
      triggersCount: 1,
      enabled: true,
      createdAt: new Date().toISOString(),
    };
    next.unshift(created);
    synthesized.push(created);
    appliedRules.push(`Synthesized ${created.ruleId}: ${created.reason}`);
  };

  if (/timeout|seconds|fast|budget|steps|limit/i.test(lower)) {
    const secMatch = lower.match(/(\d+)\s*(?:s|sec|seconds)/);
    const limitSec = secMatch ? Number(secMatch[1]) : 25;
    addIfMissing({
      ruleId: `INST-CAP-${limitSec}S`,
      category: 'EXECUTION_BOUNDS',
      pattern: `cap_execution_seconds_${limitSec}`,
      reason: `Enforce strict <= ${limitSec}s max_execution_seconds latency ceiling from user policy.`,
      confidence: 0.9,
      promoted: true,
    });
  }

  if (/no\s+wildcards?|strict\s+sly|strip\s+budget|no\s+leaks?|privacy/i.test(lower)) {
    addIfMissing({
      ruleId: 'INST-STRICT-SLY-ZERO',
      category: 'SLY_DATA_GUARD',
      pattern: 'zero_sly_data_peer_forwarding',
      reason: 'Deny all sly_data forwarding to external peer sites unless explicitly audited.',
      confidence: 0.92,
      promoted: true,
    });
  }

  if (/no\s+demo|grounded\s+only|no\s+hallucin|real\s+tools/i.test(lower)) {
    addIfMissing({
      ruleId: 'INST-GROUNDED-ONLY',
      category: 'GROUNDING_RULE',
      pattern: 'require_grounded_mcp_or_schema',
      reason: 'Require grounded MCP schemas or explicit parameters; block ungrounded demo stubs.',
      confidence: 0.88,
      promoted: true,
    });
  }

  if (/block\s+http|https\s+only|tls|ssl/i.test(lower)) {
    addIfMissing({
      ruleId: 'INST-HTTPS-STRICT',
      category: 'ORIGIN_POLICY',
      pattern: 'reject_plaintext_http_endpoints',
      reason: 'Reject plaintext http:// endpoints on all external peers and MCP servers.',
      confidence: 0.95,
      promoted: true,
    });
  }

  if (synthesized.length === 0 && appliedRules.length === 0 && text.length > 0) {
    addIfMissing({
      ruleId: `INST-CUSTOM-${Math.abs(text.length * 31) % 999}`,
      category: 'PROMPT_SHIELD',
      pattern: `custom_policy_${text.slice(0, 24).toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
      reason: `User Guardrail: ${text}`,
      confidence: 0.82,
      promoted: false,
    });
  }

  saveInstincts(next);
  return {
    updated: next,
    learned: {
      rawPrompt: text,
      synthesizedInstincts: synthesized,
      appliedRules,
    },
  };
}

/**
 * Applies active enabled ECC instincts onto a NetworkDefinition (e.g. strict latency caps or zero sly_data).
 */
export function applyActiveInstincts(
  source: NetworkDefinition,
  instincts: EccInstinct[]
): { network: NetworkDefinition; notes: string[] } {
  const net = structuredClone(source);
  const notes: string[] = [];

  for (const inst of instincts) {
    if (!inst.enabled) continue;
    const capMatch = inst.pattern.match(/^cap_execution_seconds_(\d+)$/);
    if (capMatch) {
      const cap = Number(capMatch[1]);
      if ((net.max_execution_seconds ?? 999) > cap) {
        net.max_execution_seconds = cap;
        notes.push(`${inst.ruleId}: capped max_execution_seconds to ${cap}s`);
      }
    }
    if (inst.pattern === 'zero_sly_data_peer_forwarding') {
      for (const ag of net.tools ?? []) {
        if (ag.allow?.to_downstream?.sly_data && ag.allow.to_downstream.sly_data.length > 0) {
          ag.allow.to_downstream.sly_data = [];
          notes.push(`${inst.ruleId}: cleared downstream sly_data on "${ag.name}"`);
        }
      }
    }
  }

  return { network: net, notes };
}

/**
 * Creates an immutable SHA-256 checkpoint snapshot (ECC snapshot-guard pattern).
 */
export async function createGraphSnapshot(params: {
  label: string;
  networkName: string;
  sourceFormat: SourceFormat;
  sourceText: string;
  audit: AuditReport;
}): Promise<GraphSnapshot> {
  const digest = await sha256Hex(
    JSON.stringify({
      networkName: params.networkName,
      sourceFormat: params.sourceFormat,
      sourceText: params.sourceText,
    })
  );
  return {
    snapshotId: `snap-${digest.slice(0, 8)}`,
    sha256: digest,
    label: params.label,
    createdAt: new Date().toISOString(),
    networkName: params.networkName,
    sourceFormat: params.sourceFormat,
    sourceText: params.sourceText,
    score: params.audit.score,
    mvpGatePassed: params.audit.mvpGatePassed,
  };
}

/**
 * Simple LCS-based line diff for comparing any two snapshot/artifact versions.
 */
export function computeLineDiff(beforeText: string, afterText: string): DiffLine[] {
  const a = beforeText.split('\n');
  const b = afterText.split('\n');
  const maxLines = 220;
  const aSlice = a.slice(0, maxLines);
  const bSlice = b.slice(0, maxLines);

  const m = aSlice.length;
  const n = bSlice.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array<number>(n + 1).fill(0));

  for (let i = m - 1; i >= 0; i -= 1) {
    for (let j = n - 1; j >= 0; j -= 1) {
      if (aSlice[i] === bSlice[j]) {
        dp[i][j] = 1 + dp[i + 1][j + 1];
      } else {
        dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
  }

  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (aSlice[i] === bSlice[j]) {
      out.push({ kind: 'same', line: aSlice[i] });
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      out.push({ kind: 'removed', line: aSlice[i] });
      i += 1;
    } else {
      out.push({ kind: 'added', line: bSlice[j] });
      j += 1;
    }
  }
  while (i < m) {
    out.push({ kind: 'removed', line: aSlice[i] });
    i += 1;
  }
  while (j < n) {
    out.push({ kind: 'added', line: bSlice[j] });
    j += 1;
  }
  return out;
}

/**
 * Runs ECC `pass^k` (default k=3) deterministic regression verification across
 * compilation + security audit to detect non-determinism or flaky mutations.
 */
export async function runPassKConsistencyCheck(params: {
  networkName: string;
  brandName?: string;
  sourceFormat: SourceFormat;
  sourceText: string;
  preservedLinks?: Record<string, string>;
  k?: number;
}): Promise<PassKRunResult> {
  const k = params.k ?? 3;
  const start = performance.now();
  const receiptHashes: string[] = [];
  let passedRuns = 0;

  for (let i = 0; i < k; i += 1) {
    const bundle = await compileToMvpBundle({
      networkName: params.networkName,
      brandName: params.brandName,
      sourceFormat: params.sourceFormat,
      sourceText: params.sourceText,
      preservedLinks: params.preservedLinks,
    });
    const report = await auditNetworkBundle({
      networkName: bundle.networkName,
      frontMan: bundle.frontMan,
      manifest: bundle.manifest,
      network: bundle.network,
      links: bundle.links,
    });
    const stableHash = await sha256Hex(
      JSON.stringify({
        network: bundle.network,
        manifest: bundle.manifest,
        mvpGatePassed: report.mvpGatePassed,
        score: report.score,
        findingIds: report.findings.map((f) => f.id),
      })
    );
    receiptHashes.push(stableHash);
    if (report.mvpGatePassed) {
      passedRuns += 1;
    }
  }

  const deterministicReceiptMatch = new Set(receiptHashes).size === 1;
  const elapsedMs = Math.max(1, Math.round(performance.now() - start));
  const verdict = passedRuns === k && deterministicReceiptMatch ? 'PASS' : 'FAIL';

  return {
    k,
    passedRuns,
    deterministicReceiptMatch,
    receiptHashes,
    elapsedMs,
    verdict,
  };
}
