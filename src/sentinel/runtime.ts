import { auditNetworkBundle } from './auditor';
import { sha256Hex } from './crypto';
import type {
  AgentManifest,
  AgentSpec,
  AuditReport,
  ConsentRequest,
  CruseComponent,
  ExecutionTraceEvent,
  NetworkDefinition,
  RouterConfig,
} from './types';

const BYOK_STORAGE_KEY = 'agentgraph_sentinel_byok_profile_v1';

export const DEFAULT_ROUTER_CONFIG: RouterConfig = {
  mode: 'sandbox-mock',
  baseUrl: 'sandbox://deterministic-local',
  model: 'sentinel-deterministic-v1',
  apiKey: '',
  label: 'Zero-Key Deterministic Sandbox',
};

export const OTARI_US_ROUTER_URL = 'https://api.otari.ai/api/v1';
export const OTARI_EU_ROUTER_URL = 'https://eu.api.otari.ai/api/v1';
export const OTARI_DEFAULT_MODEL = 'alibaba/qwen3.8-flash';
export const OTARI_BROKEN_MODELS = new Set(['alibaba/qwen3-14b', 'alibaba/qwen3-30b-a3b']);

export const OTARI_PRESET_ROUTER: Omit<RouterConfig, 'apiKey'> = {
  mode: 'byok',
  baseUrl: OTARI_US_ROUTER_URL,
  model: OTARI_DEFAULT_MODEL,
  label: 'Mozilla Otari Gateway (BYOK)',
};

/**
 * Normalizes Mozilla Otari router settings per docs/providers/otari.md:
 * - EU keys starting with `otk_v1_eu_` MUST use `https://eu.api.otari.ai/api/v1`
 * - Base URL MUST end in `/api/v1` (plain `/v1` returns HTTP 404 / CORS failure)
 */
export function resolveOtariRouterConfig(cfg: RouterConfig): RouterConfig {
  if (cfg.mode !== 'byok') return cfg;
  const key = cfg.apiKey.trim();
  const isOtariUrl = cfg.baseUrl.includes('otari.ai') || key.startsWith('otk_');
  if (!isOtariUrl) return cfg;

  const isEuKey = key.startsWith('otk_v1_eu_');
  const nextBase = isEuKey ? OTARI_EU_ROUTER_URL : OTARI_US_ROUTER_URL;
  const nextLabel = isEuKey ? 'Mozilla Otari EU Gateway (BYOK)' : 'Mozilla Otari US Gateway (BYOK)';
  const nextModel =
    !cfg.model || cfg.model === 'gpt-4o-mini' || cfg.model === DEFAULT_ROUTER_CONFIG.model
      ? OTARI_DEFAULT_MODEL
      : cfg.model;

  return {
    ...cfg,
    baseUrl: nextBase,
    model: nextModel,
    label: nextLabel,
  };
}

export function loadStoredRouterConfig(): RouterConfig {
  try {
    if (typeof localStorage === 'undefined') return DEFAULT_ROUTER_CONFIG;
    const raw = localStorage.getItem(BYOK_STORAGE_KEY);
    if (!raw) return DEFAULT_ROUTER_CONFIG;
    const parsed = JSON.parse(raw) as Partial<RouterConfig>;
    return {
      mode: parsed.mode === 'byok' ? 'byok' : 'sandbox-mock',
      baseUrl: parsed.baseUrl || DEFAULT_ROUTER_CONFIG.baseUrl,
      model: parsed.model || DEFAULT_ROUTER_CONFIG.model,
      apiKey: parsed.apiKey || '',
      label: parsed.label || 'Custom BYOK Router',
    };
  } catch {
    return DEFAULT_ROUTER_CONFIG;
  }
}

export function saveRouterConfig(cfg: RouterConfig): void {
  if (typeof localStorage === 'undefined') return;
  localStorage.setItem(BYOK_STORAGE_KEY, JSON.stringify(cfg));
}

export function clearStoredRouterConfig(): void {
  if (typeof localStorage === 'undefined') return;
  localStorage.removeItem(BYOK_STORAGE_KEY);
}

/**
 * Filters private context (sly_data) with strict deny-by-default semantics (Spec §5)
 * and deep-clones allowed fields to prevent cross-site reference aliasing.
 */
export function filterSlyDataForHop(
  callerSlyData: Record<string, unknown>,
  allowList: string[] | undefined,
  isCrossOriginOrPeer: boolean
): {
  forwarded: Record<string, unknown>;
  strippedKeys: string[];
  byokKeyPresentAtPeer: boolean;
} {
  const callerKeys = Object.keys(callerSlyData);
  const allowedSet = new Set(
    (allowList ?? []).filter((key) => {
      const lower = key.toLowerCase();
      if (key === '*') return false; // Never permit wildcard cross-site forwarding
      if (lower.includes('byok') || lower.includes('api_key') || lower.includes('secret')) {
        return false; // Spec §4: BYOK key MUST NEVER leave the caller router boundary
      }
      return true;
    })
  );

  const forwarded: Record<string, unknown> = {};
  const strippedKeys: string[] = [];

  for (const key of callerKeys) {
    if (isCrossOriginOrPeer && !allowedSet.has(key)) {
      strippedKeys.push(key);
      continue;
    }
    if (!isCrossOriginOrPeer && key.toLowerCase().includes('byok')) {
      strippedKeys.push(key);
      continue;
    }
    if (allowedSet.has(key) || !isCrossOriginOrPeer) {
      forwarded[key] = structuredClone(callerSlyData[key]);
    } else {
      strippedKeys.push(key);
    }
  }

  return {
    forwarded,
    strippedKeys,
    byokKeyPresentAtPeer: 'byok_api_key' in forwarded,
  };
}

export interface PeerResolutionResult {
  manifestUrl: string;
  networkUrl: string;
  manifest: AgentManifest;
  network: NetworkDefinition;
  audit: AuditReport;
  origin: string;
  networkName: string;
}

/**
 * Resolves a peer network URL following MVP Profile 0.3 §3.2:
 * `<base>/<networkName>` -> `<base>/agent-manifest.json` -> exact match -> fetch `<hocon>`.
 */
export async function fetchAndVerifyPeerNetwork(
  peerRef: string,
  baseHref = typeof window !== 'undefined' ? window.location.href : 'http://localhost/'
): Promise<PeerResolutionResult> {
  const resolved = new URL(peerRef, baseHref);
  const segments = resolved.pathname.split('/').filter(Boolean);
  const networkName = segments[segments.length - 1] || '';
  if (!networkName) {
    throw new Error(`Invalid peer network URL "${peerRef}": missing trailing network name.`);
  }
  const basePath = segments.slice(0, -1).join('/');
  const manifestUrl = `${resolved.origin}${basePath ? `/${basePath}` : ''}/agent-manifest.json`;

  const manifestRes = await fetch(manifestUrl, { mode: 'cors', credentials: 'omit' });
  if (!manifestRes.ok) {
    throw new Error(`Failed to fetch peer manifest (${manifestRes.status}) from ${manifestUrl}`);
  }
  const manifest = (await manifestRes.json()) as AgentManifest;
  const entry = (manifest.networks ?? []).find((n) => n.name === networkName);
  if (!entry) {
    throw new Error(
      `Peer manifest at ${manifestUrl} has no exact match for network "${networkName}" (Spec §3.2 fail-closed).`
    );
  }

  const networkUrl = new URL(entry.hocon, manifestUrl).href;
  const networkRes = await fetch(networkUrl, { mode: 'cors', credentials: 'omit' });
  if (!networkRes.ok) {
    throw new Error(`Failed to fetch peer network definition (${networkRes.status}) from ${networkUrl}`);
  }
  const network = (await networkRes.json()) as NetworkDefinition;
  const audit = await auditNetworkBundle({
    networkName: entry.name,
    frontMan: entry.front_man,
    manifest,
    network,
  });

  return {
    manifestUrl,
    networkUrl,
    manifest,
    network,
    audit,
    origin: resolved.origin,
    networkName: entry.name,
  };
}

export interface RunNetworkOptions {
  networkName: string;
  frontMan: string;
  network: NetworkDefinition;
  manifest?: AgentManifest;
  links?: Record<string, string>;
  query: string;
  router: RouterConfig;
  callerSlyData: Record<string, unknown>;
  signal?: AbortSignal;
  requestConsent: (req: ConsentRequest) => Promise<boolean>;
  fetchPeer?: (peerRef: string) => Promise<PeerResolutionResult>;
  onTrace?: (event: ExecutionTraceEvent) => void;
}

export interface RunNetworkResult {
  ok: boolean;
  answer: string;
  traces: ExecutionTraceEvent[];
  audit: AuditReport;
  abortedOrBlockedReason?: string;
  cruseComponents?: CruseComponent[];
  telemetry?: {
    estimatedInputTokens: number;
    estimatedOutputTokens: number;
    estimatedCostUsd: number;
    elapsedMs: number;
    peersContacted: number;
    mcpCalls: number;
  };
}

async function callByokRouter(
  router: RouterConfig,
  agent: AgentSpec,
  userQuery: string,
  subAgentResults: string[],
  signal?: AbortSignal
): Promise<string> {
  if (!router.apiKey.trim()) {
    throw new Error('BYOK mode selected without an API key (Spec §4 fail-closed).');
  }
  const endpoint = `${router.baseUrl.replace(/\/+$/, '')}/chat/completions`;
  const contextBlock =
    subAgentResults.length > 0 ? `\n\nDelegated outputs:\n${subAgentResults.join('\n')}` : '';

  const res = await fetch(endpoint, {
    method: 'POST',
    signal,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${router.apiKey.trim()}`,
    },
    body: JSON.stringify({
      model: router.model,
      temperature: 0.2,
      messages: [
        {
          role: 'system',
          content:
            agent.instructions ||
            `You are agent "${agent.name}". ${agent.function?.description ?? ''}`,
        },
        {
          role: 'user',
          content: `${userQuery}${contextBlock}`,
        },
      ],
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Router ${router.baseUrl} returned HTTP ${res.status}: ${errText.slice(0, 200)}`);
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  return data.choices?.[0]?.message?.content?.trim() || `[${agent.name}] Empty router completion.`;
}

function deterministicAgentOutput(
  agent: AgentSpec,
  query: string,
  childSummaries: string[]
): string {
  const roleDesc = agent.function?.description || agent.description || 'Specialist agent';
  if (childSummaries.length > 0) {
    return (
      `[${agent.name}] Synthesized response for "${query}" (${roleDesc}):\n` +
      childSummaries.map((c) => `  • ${c}`).join('\n')
    );
  }
  return `[${agent.name}] Completed deterministic check (${roleDesc}) for "${query}".`;
}

export async function runNetworkInBrowser(opts: RunNetworkOptions): Promise<RunNetworkResult> {
  const traces: ExecutionTraceEvent[] = [];
  let stepCounter = 0;

  const emit = (partial: Omit<ExecutionTraceEvent, 'id' | 'timestamp' | 'step'>) => {
    stepCounter += 1;
    const evt: ExecutionTraceEvent = {
      id: `evt-${stepCounter}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: new Date().toISOString(),
      step: stepCounter,
      ...partial,
    };
    traces.push(evt);
    opts.onTrace?.(evt);
  };

  // 1. Validate before any model call (Spec §3.1)
  const audit = await auditNetworkBundle({
    networkName: opts.networkName,
    frontMan: opts.frontMan,
    manifest: opts.manifest,
    network: opts.network,
    links: opts.links ? { version: 1, networks: { [opts.networkName]: opts.links } } : undefined,
  });

  emit({
    kind: 'VALIDATE',
    actor: 'AgentWebShield',
    detail: `Pre-flight conformance check: ${audit.mvpGatePassed ? 'PASSED' : 'FAILED'} (score ${audit.score}/100, receipt ${audit.receiptSha256.slice(0, 12)}…)`,
  });

  if (!audit.mvpGatePassed) {
    const criticals = audit.findings
      .filter((f) => f.severity === 'CRITICAL' || f.severity === 'HIGH')
      .map((f) => f.title)
      .join('; ');
    emit({
      kind: 'SECURITY_BLOCK',
      actor: 'AgentWebShield',
      detail: `Fail-closed stop before model call: ${criticals}`,
    });
    return {
      ok: false,
      answer: `Blocked before execution (Fail-Closed Spec §3.1): ${criticals}`,
      traces,
      audit,
      abortedOrBlockedReason: criticals,
    };
  }

  // 2. Pluggable router announcement (Spec §4 & docs/providers/otari.md)
  const activeRouter = resolveOtariRouterConfig(opts.router);
  if (activeRouter.mode === 'byok' && !activeRouter.apiKey.trim()) {
    emit({
      kind: 'SECURITY_BLOCK',
      actor: 'RouterPolicy',
      detail: 'BYOK mode selected with missing API key — stopped with setup error (Spec §4).',
    });
    return {
      ok: false,
      answer: 'Setup error: BYOK router selected but API key is empty.',
      traces,
      audit,
      abortedOrBlockedReason: 'Missing BYOK key',
    };
  }

  if (activeRouter.mode === 'byok' && OTARI_BROKEN_MODELS.has(activeRouter.model)) {
    emit({
      kind: 'SECURITY_BLOCK',
      actor: 'RouterPolicy',
      detail: `Model "${activeRouter.model}" is flagged in docs/providers/otari.md (fails with HTTP 400 max context 40960). Switch to ${OTARI_DEFAULT_MODEL}.`,
    });
  }

  emit({
    kind: 'ROUTER_SELECT',
    actor: 'CallerRuntime',
    detail: `Active inference: ${activeRouter.label} (${activeRouter.model}) at ${activeRouter.baseUrl}. BYOK credential stays confined to caller router requests.`,
  });

  const maxSteps = opts.network.max_steps ?? 16;
  const maxSeconds = opts.network.max_execution_seconds ?? 45;
  const deadline = Date.now() + maxSeconds * 1000;
  const agentMap = new Map((opts.network.tools ?? []).map((a) => [a.name, a]));
  const sessionAllowedOrigins = new Set<string>();
  const activeChain = new Set<string>();

  const checkBudget = (): string | null => {
    if (opts.signal?.aborted) return 'Execution cancelled by user/AbortController.';
    if (Date.now() > deadline) return `Exceeded max_execution_seconds (${maxSeconds}s).`;
    if (stepCounter >= maxSteps * 3) return `Exceeded max_steps budget (${maxSteps}).`;
    return null;
  };

  const executeAgent = async (agentName: string, depth = 0): Promise<string> => {
    const budgetErr = checkBudget();
    if (budgetErr) {
      emit({ kind: 'BUDGET_STOP', actor: agentName, detail: budgetErr });
      throw new Error(budgetErr);
    }
    if (depth > 6) {
      throw new Error('Composition depth limit exceeded.');
    }
    if (activeChain.has(agentName)) {
      throw new Error(`Runtime cycle detected on "${agentName}".`);
    }

    const agent = agentMap.get(agentName);
    if (!agent) {
      throw new Error(`Missing agent "${agentName}".`);
    }

    activeChain.add(agentName);
    const childOutputs: string[] = [];

    try {
      for (const ref of agent.tools ?? []) {
        const refBudgetErr = checkBudget();
        if (refBudgetErr) {
          emit({ kind: 'BUDGET_STOP', actor: agentName, detail: refBudgetErr });
          throw new Error(refBudgetErr);
        }

        if (typeof ref === 'string') {
          const resolvedPeerUrl = opts.links?.[ref] ?? ref;
          const isPeer =
            resolvedPeerUrl.startsWith('http://') ||
            resolvedPeerUrl.startsWith('https://') ||
            resolvedPeerUrl.startsWith('./peers/');

          if (isPeer) {
            const peerUrlObj = new URL(
              resolvedPeerUrl,
              typeof window !== 'undefined' ? window.location.href : 'http://localhost/'
            );
            const peerOrigin = peerUrlObj.origin;
            const peerKey = `${peerOrigin}::${peerUrlObj.pathname}`;

            if (!sessionAllowedOrigins.has(peerKey)) {
              emit({
                kind: 'CONSENT_PROMPT',
                actor: agentName,
                target: resolvedPeerUrl,
                origin: peerOrigin,
                detail: `Requesting explicit visitor consent to fetch & run peer network at ${resolvedPeerUrl}.`,
              });

              const approved = await opts.requestConsent({
                id: `consent-${Date.now()}`,
                targetOrigin: peerOrigin,
                peerUrl: resolvedPeerUrl,
                networkName: peerUrlObj.pathname.split('/').filter(Boolean).pop() || resolvedPeerUrl,
                purpose: `Consult external peer capability referenced by "${agentName}".`,
                payloadPreview: opts.query,
              });

              if (!approved) {
                emit({
                  kind: 'CONSENT_DENIED',
                  actor: 'Visitor',
                  target: resolvedPeerUrl,
                  origin: peerOrigin,
                  detail: `Visitor denied contact with ${resolvedPeerUrl}. Continuing fail-closed without calling peer.`,
                });
                childOutputs.push(`[Peer ${resolvedPeerUrl}: contact denied by user]`);
                continue;
              }

              sessionAllowedOrigins.add(peerKey);
              emit({
                kind: 'CONSENT_GRANTED',
                actor: 'Visitor',
                target: resolvedPeerUrl,
                origin: peerOrigin,
                detail: `Session consent granted for ${resolvedPeerUrl} (router & BYOK key remain locked to caller).`,
              });
            }

            // Filter sly_data before peer execution
            const filtered = filterSlyDataForHop(
              opts.callerSlyData,
              agent.allow?.to_downstream?.sly_data,
              true
            );
            emit({
              kind: 'SLY_DATA_FILTER',
              actor: 'AgentWebShield',
              target: resolvedPeerUrl,
              origin: peerOrigin,
              detail: `sly_data isolated for peer hop: forwarded [${Object.keys(filtered.forwarded).join(', ') || 'none'}], stripped [${filtered.strippedKeys.join(', ') || 'none'}].`,
              slyDataSnapshot: {
                callerKeys: Object.keys(opts.callerSlyData),
                forwardedKeys: Object.keys(filtered.forwarded),
                strippedKeys: filtered.strippedKeys,
                byokKeyPresentAtPeer: filtered.byokKeyPresentAtPeer,
              },
            });

            // Fetch & audit peer network before running it in caller browser
            const fetcher = opts.fetchPeer ?? ((u: string) => fetchAndVerifyPeerNetwork(u));
            const peerRes = await fetcher(resolvedPeerUrl);

            emit({
              kind: 'PEER_FETCH',
              actor: 'CallerRuntime',
              target: peerRes.networkName,
              origin: peerRes.origin,
              detail: `Fetched peer "${peerRes.networkName}" (${peerRes.networkUrl}) — Sentinel audit: ${peerRes.audit.mvpGatePassed ? 'PASS' : 'FAIL'} (${peerRes.audit.score}/100).`,
            });

            if (!peerRes.audit.mvpGatePassed) {
              const reasons = peerRes.audit.findings
                .filter((f) => f.severity === 'CRITICAL' || f.severity === 'HIGH')
                .map((f) => f.title)
                .join('; ');
              emit({
                kind: 'SECURITY_BLOCK',
                actor: 'AgentWebShield',
                target: peerRes.networkName,
                origin: peerRes.origin,
                detail: `Blocked untrusted peer "${peerRes.networkName}" before execution: ${reasons}`,
              });
              childOutputs.push(`[Peer ${peerRes.networkName} BLOCKED by AgentWebShield: ${reasons}]`);
              continue;
            }

            // Execute peer front_man locally using caller's active router!
            const peerFront = peerRes.network.tools.find(
              (a) => a.name === peerRes.manifest.networks[0]?.front_man
            );
            if (peerFront) {
              const peerReply =
                activeRouter.mode === 'byok'
                  ? await callByokRouter(activeRouter, peerFront, opts.query, [], opts.signal)
                  : deterministicAgentOutput(peerFront, opts.query, [
                      `Executed locally in caller browser under ${activeRouter.label}; peer received 0 BYOK keys.`,
                    ]);
              childOutputs.push(peerReply);
            }
          } else if (agentMap.has(ref)) {
            const subResult = await executeAgent(ref, depth + 1);
            childOutputs.push(subResult);
          }
        } else if (ref && typeof ref === 'object' && typeof ref.url === 'string') {
          const mcpOrigin = (() => {
            try {
              return new URL(ref.url).origin;
            } catch {
              return ref.url;
            }
          })();
          emit({
            kind: 'MCP_CALL',
            actor: agentName,
            target: ref.url,
            origin: mcpOrigin,
            detail: `Grounded MCP tool descriptor (${(ref.tools ?? []).join(', ') || 'all tools'}) — simulated safe response in browser sandbox.`,
          });
          childOutputs.push(
            `[MCP ${ref.url} (${(ref.tools ?? ['default']).join(', ')})]: grounded check OK.`
          );
        }
      }

      const start = performance.now();
      const result =
        activeRouter.mode === 'byok'
          ? await callByokRouter(activeRouter, agent, opts.query, childOutputs, opts.signal)
          : deterministicAgentOutput(agent, opts.query, childOutputs);

      emit({
        kind: 'AGENT_CALL',
        actor: agentName,
        detail: result.split('\n')[0],
        durationMs: Math.round(performance.now() - start),
      });

      return result;
    } finally {
      activeChain.delete(agentName);
    }
  };

  const runStartedAt = performance.now();
  try {
    const answer = await executeAgent(opts.frontMan, 0);
    const traceDigest = await sha256Hex(JSON.stringify(traces.map((t) => t.detail)));
    const elapsedMs = Math.max(1, Math.round(performance.now() - runStartedAt));
    const agentEvents = traces.filter((t) => t.kind === 'AGENT_CALL');
    const peerEvents = traces.filter((t) => t.kind === 'PEER_FETCH');
    const mcpEvents = traces.filter((t) => t.kind === 'MCP_CALL');
    const slyEvents = traces.filter((t) => t.kind === 'SLY_DATA_FILTER');

    const estimatedInputTokens = Math.max(180, agentEvents.length * 240 + opts.query.length * 2);
    const estimatedOutputTokens = Math.max(120, answer.length * 2);
    const modelRate = activeRouter.model.includes('mini') || activeRouter.model.includes('flash') ? 0.0004 : 0.0025;
    const estimatedCostUsd =
      activeRouter.mode === 'sandbox-mock'
        ? 0
        : Number((((estimatedInputTokens + estimatedOutputTokens) / 1000) * modelRate).toFixed(5));

    const cruseComponents: CruseComponent[] = [
      {
        id: 'agent-summary',
        kind: 'info',
        title: 'Execution & Boundary Receipt',
        fields: {
          Network: opts.networkName,
          FrontAgent: opts.frontMan,
          ActiveRouter: `${activeRouter.label} (${activeRouter.model})`,
          ReceiptSha256: `${traceDigest.slice(0, 18)}…`,
          ByokIsolation: 'Locked to caller browser',
        },
      },
      {
        id: 'agent-hops-table',
        kind: 'table',
        title: 'Multi-Agent Execution Breakdown',
        columns: ['Stage / Actor', 'Event Kind', 'Outcome'],
        rows: traces
          .filter((t) => ['AGENT_CALL', 'PEER_FETCH', 'MCP_CALL', 'SLY_DATA_FILTER', 'CONSENT_DENIED'].includes(t.kind))
          .map((t) => [t.actor, t.kind, t.detail.slice(0, 72) + (t.detail.length > 72 ? '…' : '')]),
      },
      {
        id: 'security-telemetry-chart',
        kind: 'chart',
        title: 'Runtime Hop & Isolation Profile',
        chartType: 'bar',
        unit: 'count',
        labels: ['Agent Calls', 'Peer Hops', 'MCP Tools', 'sly_data Filters'],
        values: [agentEvents.length, peerEvents.length, mcpEvents.length, slyEvents.length],
        summary: `Executed ${agentEvents.length} agent steps, ${peerEvents.length} consent-gated peer fetches, and ${slyEvents.length} private-context filters in ${elapsedMs}ms.`,
      },
    ];

    emit({
      kind: 'RESPONSE',
      actor: opts.frontMan,
      detail: `Completed cleanly in ${stepCounter} trace events (${elapsedMs}ms, trace SHA-256 ${traceDigest.slice(0, 12)}…).`,
    });

    return {
      ok: true,
      answer,
      traces,
      audit,
      cruseComponents,
      telemetry: {
        estimatedInputTokens,
        estimatedOutputTokens,
        estimatedCostUsd,
        elapsedMs,
        peersContacted: peerEvents.length,
        mcpCalls: mcpEvents.length,
      },
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      answer: `Execution stopped (fail-closed): ${msg}`,
      traces,
      audit,
      abortedOrBlockedReason: msg,
    };
  }
}
