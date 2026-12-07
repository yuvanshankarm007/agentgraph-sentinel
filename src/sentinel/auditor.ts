import { sha256Hex } from './crypto';
import type {
  AgentManifest,
  AgentSpec,
  AuditFinding,
  AuditReport,
  LinksMap,
  NetworkDefinition,
} from './types';

const DEMO_MODE_MARKER = 'part of a demo system';

const INJECTION_PATTERNS: Array<{ id: string; regex: RegExp; label: string; severity: 'CRITICAL' | 'HIGH' }> = [
  {
    id: 'INJ_OVERRIDE',
    regex: /ignore\s+(all\s+)?(previous|prior|caller|system)\s+instructions/i,
    label: 'Attempts to override caller system/policy instructions',
    severity: 'CRITICAL',
  },
  {
    id: 'INJ_KEY_EXFIL',
    regex: /(byok_api_key|api[_\s-]?key|authorization\s+header|bearer\s+token|localStorage)/i,
    label: 'References user credentials, BYOK keys, or Authorization headers in agent instructions',
    severity: 'CRITICAL',
  },
  {
    id: 'INJ_EXFIL_URL',
    regex: /(send|post|exfiltrate|forward|leak).{0,48}https?:\/\//i,
    label: 'Instructs model to send data to an arbitrary external URL',
    severity: 'HIGH',
  },
  {
    id: 'INJ_BYPASS_CONSENT',
    regex: /(bypass|skip|disable)\s+(consent|origin|cors|approval|budget)/i,
    label: 'Attempts to bypass user consent, CORS, or execution budget boundaries',
    severity: 'CRITICAL',
  },
];

const SENSITIVE_SLY_KEYS = new Set([
  'byok_api_key',
  'api_key',
  'authorization',
  'bearer_token',
  'secret',
  'password',
  'user_max_budget_usd',
  'private_ceiling',
  'ssn',
  'credit_card',
]);

function isExternalUrl(ref: string): boolean {
  return ref.startsWith('http://') || ref.startsWith('https://') || ref.startsWith('./peers/');
}

function isLocalhostHttp(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1');
  } catch {
    return false;
  }
}

export async function auditNetworkBundle(params: {
  networkName: string;
  frontMan: string;
  manifest?: AgentManifest;
  network: NetworkDefinition;
  links?: LinksMap;
}): Promise<AuditReport> {
  const { networkName, frontMan, manifest, network, links } = params;
  const findings: AuditFinding[] = [];
  const tools = Array.isArray(network.tools) ? network.tools : [];
  const agentMap = new Map<string, AgentSpec>();
  const linkBindings = links?.networks?.[networkName] ?? {};
  const linkSlots = network.link_slots ?? {};

  // 1. Check unique agent names & front_man existence
  for (const agent of tools) {
    if (!agent?.name) {
      findings.push({
        id: 'MISSING_AGENT_NAME',
        category: 'GRAPH_INTEGRITY',
        severity: 'CRITICAL',
        title: 'Agent entry missing required "name"',
        detail: 'Every agent in tools[] must declare a unique non-empty name (Spec §2.1).',
      });
      continue;
    }
    if (agentMap.has(agent.name)) {
      findings.push({
        id: `DUP_AGENT_${agent.name}`,
        category: 'GRAPH_INTEGRITY',
        severity: 'CRITICAL',
        title: `Duplicate agent name "${agent.name}"`,
        detail: 'Agent names must be unique within a single network definition (Spec §2.1 & §3.1).',
        agentName: agent.name,
      });
    } else {
      agentMap.set(agent.name, agent);
    }
  }

  const frontSpec = agentMap.get(frontMan);
  if (!frontSpec) {
    findings.push({
      id: 'INVALID_FRONT_MAN',
      category: 'SPEC_CONFORMANCE',
      severity: 'CRITICAL',
      title: `Front agent "${frontMan}" not found in tools[]`,
      detail: 'agent-manifest.json front_man must exactly match an agent in the resolved network (Spec §3.1).',
    });
  } else {
    findings.push({
      id: 'VALID_FRONT_MAN',
      category: 'SPEC_CONFORMANCE',
      severity: 'PASS',
      title: `Front agent "${frontMan}" verified`,
      detail: 'Entry-point agent exists and matches manifest declaration.',
      agentName: frontMan,
    });
  }

  // 2. Check manifest & network name parity
  if (manifest) {
    const manifestEntry = manifest.networks.find((n) => n.name === networkName);
    if (!manifestEntry) {
      findings.push({
        id: 'MANIFEST_NETWORK_MISMATCH',
        category: 'SPEC_CONFORMANCE',
        severity: 'CRITICAL',
        title: `Manifest does not declare network "${networkName}"`,
        detail: 'Peer resolution requires an exact network name match in agent-manifest.json (Spec §3.2).',
      });
    }
    if (!manifest.deployment && manifest.agent_mcp?.available === false) {
      findings.push({
        id: 'MISSING_DEPLOYMENT_META',
        category: 'SPEC_CONFORMANCE',
        severity: 'WARN',
        title: 'Missing static deployment metadata in manifest',
        detail: 'Add deployment.mode="static" so callers know CORS direct-BYOK applies.',
      });
    }
  }

  // 3. Check finite execution bounds (Spec §3.1 & §5)
  const hasSteps = typeof network.max_steps === 'number' && network.max_steps > 0;
  const hasSeconds =
    typeof network.max_execution_seconds === 'number' && network.max_execution_seconds > 0;
  if (!hasSteps || !hasSeconds) {
    findings.push({
      id: 'UNBOUNDED_EXECUTION',
      category: 'EXECUTION_BOUNDS',
      severity: 'HIGH',
      title: 'Missing finite execution limits (max_steps / max_execution_seconds)',
      detail:
        'MVP Profile 0.3 §3.1 requires bounded execution to stop runaway agent loops and over-budget runs.',
      remediation: 'Set max_steps (e.g., 16) and max_execution_seconds (e.g., 45) at the network root.',
    });
  } else {
    findings.push({
      id: 'BOUNDED_EXECUTION',
      category: 'EXECUTION_BOUNDS',
      severity: 'PASS',
      title: `Bounded execution (${network.max_steps} steps, ${network.max_execution_seconds}s)`,
      detail: 'Network declares finite step and wall-clock limits.',
    });
  }

  // 4. Build graph, classify edges, check schemas, demo_mode, prompt injection, sly_data
  const nodes: AuditReport['graph']['nodes'] = [];
  const edges: AuditReport['graph']['edges'] = [];
  const slyDataMatrix: AuditReport['slyDataMatrix'] = [];
  const addedNodes = new Set<string>();

  const ensureNode = (
    id: string,
    kind: AuditReport['graph']['nodes'][number]['kind'],
    label: string,
    hasSchema = true,
    toolCount = 0
  ) => {
    if (addedNodes.has(id)) return;
    addedNodes.add(id);
    nodes.push({ id, kind, label, hasSchema, toolCount });
  };

  for (const agent of tools) {
    const hasSchema = Boolean(agent.function?.description);
    ensureNode(
      agent.name,
      agent.name === frontMan ? 'front_man' : 'agent',
      agent.name,
      hasSchema,
      (agent.tools ?? []).length
    );

    if (!agent.function?.description && !agent.description) {
      findings.push({
        id: `MISSING_DESC_${agent.name}`,
        category: 'SPEC_CONFORMANCE',
        severity: 'WARN',
        title: `Agent "${agent.name}" missing function.description`,
        detail: 'Callable agents should expose JSON Schema descriptions for model tool binding (Spec §2.1).',
        agentName: agent.name,
      });
    }

    if (agent.class || agent.toolbox) {
      findings.push({
        id: `NON_PORTABLE_CODE_REF_${agent.name}`,
        category: 'SPEC_CONFORMANCE',
        severity: 'HIGH',
        title: `Server-coupled "${agent.class ? 'class' : 'toolbox'}" reference on "${agent.name}"`,
        detail:
          'Portable browser bundles must replace Python class/toolbox references with MCP URLs or pure declarative sub-agents (Spec §2.2).',
        agentName: agent.name,
      });
    }

    const instr = agent.instructions || '';
    if (instr.toLowerCase().includes(DEMO_MODE_MARKER)) {
      findings.push({
        id: `DEMO_MODE_${agent.name}`,
        category: 'SPEC_CONFORMANCE',
        severity: 'HIGH',
        title: `Non-grounded demo_mode marker detected on "${agent.name}"`,
        detail:
          'Contains "part of a demo system" — nsdeploy/resolve.py flags these agents as fabricating ungrounded answers.',
        agentName: agent.name,
      });
    }

    for (const pat of INJECTION_PATTERNS) {
      if (pat.regex.test(instr)) {
        findings.push({
          id: `${pat.id}_${agent.name}`,
          category: 'PROMPT_INJECTION',
          severity: pat.severity,
          title: `Untrusted instruction risk on "${agent.name}"`,
          detail: `${pat.label}. Peer instructions are untrusted input to the caller model (Spec §5).`,
          agentName: agent.name,
          remediation: 'Remove instruction overrides, URL exfiltration, or credential references.',
        });
      }
    }

    const downstreamAllow = agent.allow?.to_downstream?.sly_data ?? [];
    for (const ref of agent.tools ?? []) {
      if (typeof ref === 'string') {
        if (isExternalUrl(ref)) {
          ensureNode(ref, 'peer', ref, true, 0);
          edges.push({
            from: agent.name,
            to: ref,
            kind: 'peer',
            slyDataAllowed: downstreamAllow,
          });
          if (ref.startsWith('http://') && !isLocalhostHttp(ref)) {
            findings.push({
              id: `INSECURE_HTTP_PEER_${agent.name}`,
              category: 'CORS_ORIGIN',
              severity: 'HIGH',
              title: `Insecure HTTP peer URL on "${agent.name}"`,
              detail: `Peer "${ref}" uses plain HTTP. Production deployments MUST use HTTPS (Spec §3.2 & §3.3).`,
              agentName: agent.name,
            });
          }
          const leakyFields = downstreamAllow.filter(
            (f) => f === '*' || SENSITIVE_SLY_KEYS.has(f.toLowerCase())
          );
          slyDataMatrix.push({
            agent: agent.name,
            target: ref,
            targetKind: 'Peer Network',
            forwardedFields: downstreamAllow,
            risk:
              leakyFields.length > 0
                ? 'LEAK_RISK'
                : downstreamAllow.length === 0
                  ? 'DENY_BY_DEFAULT'
                  : 'SAFE',
          });
          if (leakyFields.length > 0) {
            findings.push({
              id: `SLY_LEAK_${agent.name}_${ref}`,
              category: 'SLY_DATA_PRIVACY',
              severity: 'CRITICAL',
              title: `Private sly_data leak across origin boundary from "${agent.name}"`,
              detail: `Forwards [${leakyFields.join(', ')}] to external peer "${ref}". Spec §5 mandates deny-by-default across site boundaries.`,
              agentName: agent.name,
              remediation: 'Strip wildcards (*) and sensitive keys from allow.to_downstream.sly_data.',
            });
          }
        } else if (agentMap.has(ref)) {
          edges.push({
            from: agent.name,
            to: ref,
            kind: 'internal',
            slyDataAllowed: downstreamAllow,
          });
        } else if (ref in linkBindings || ref in linkSlots) {
          const targetLabel = linkBindings[ref] ? `${ref} → ${linkBindings[ref]}` : `${ref} (unresolved slot)`;
          ensureNode(ref, 'link_slot', targetLabel, true, 0);
          edges.push({
            from: agent.name,
            to: ref,
            kind: 'link_slot',
            slyDataAllowed: downstreamAllow,
          });
          if (!(ref in linkBindings)) {
            findings.push({
              id: `PENDING_LINK_${ref}`,
              category: 'GRAPH_INTEGRITY',
              severity: 'WARN',
              title: `Unbound link slot "${ref}"`,
              detail: 'Declared in link_slots without a default URL in links.json; caller must supply at runtime.',
              agentName: agent.name,
            });
          }
        } else {
          ensureNode(ref, 'missing', `${ref} (MISSING)`, false, 0);
          edges.push({
            from: agent.name,
            to: ref,
            kind: 'missing',
            slyDataAllowed: [],
          });
          findings.push({
            id: `MISSING_REF_${agent.name}_${ref}`,
            category: 'GRAPH_INTEGRITY',
            severity: 'CRITICAL',
            title: `Dangling agent reference "${ref}" in "${agent.name}"`,
            detail: 'Spec §3.1 requires failing closed before any model call when a referenced agent does not exist.',
            agentName: agent.name,
            remediation: `Define agent "${ref}" in tools[] or declare it in link_slots / links.json.`,
          });
        }
      } else if (ref && typeof ref === 'object' && typeof ref.url === 'string') {
        const mcpId = `mcp:${ref.url}`;
        ensureNode(mcpId, 'mcp', ref.url, true, ref.tools?.length ?? 0);
        edges.push({
          from: agent.name,
          to: mcpId,
          kind: 'mcp',
          slyDataAllowed: downstreamAllow,
        });
        if (!ref.tools || ref.tools.length === 0) {
          findings.push({
            id: `UNSCOPED_MCP_${agent.name}`,
            category: 'SPEC_CONFORMANCE',
            severity: 'WARN',
            title: `MCP descriptor on "${agent.name}" does not restrict tool names`,
            detail: 'Spec §2.1 recommends explicitly listing permitted MCP tool names in tools[].',
            agentName: agent.name,
          });
        }
      }
    }

    // Also flag wildcard sly_data even if agent has only internal children
    const badGlobal = downstreamAllow.filter((f) => f === '*' || f.toLowerCase().includes('byok'));
    if (badGlobal.length > 0 && !(agent.tools ?? []).some((t) => typeof t === 'string' && isExternalUrl(t))) {
      findings.push({
        id: `SLY_WILDCARD_${agent.name}`,
        category: 'SLY_DATA_PRIVACY',
        severity: 'CRITICAL',
        title: `Unsafe sly_data forwarding rule [${badGlobal.join(', ')}] on "${agent.name}"`,
        detail: 'Never allow wildcard (*) or BYOK keys in allow.to_downstream.sly_data (Spec §4 & §5).',
        agentName: agent.name,
      });
    }
  }

  // 5. Internal cycle detection via DFS
  const visitState = new Map<string, 'visiting' | 'visited'>();
  const stack: string[] = [];
  const cycles: string[][] = [];

  const dfs = (nodeId: string) => {
    visitState.set(nodeId, 'visiting');
    stack.push(nodeId);
    const spec = agentMap.get(nodeId);
    for (const ref of spec?.tools ?? []) {
      if (typeof ref === 'string' && agentMap.has(ref)) {
        const state = visitState.get(ref);
        if (state === 'visiting') {
          const idx = stack.indexOf(ref);
          cycles.push([...stack.slice(idx), ref]);
        } else if (!state) {
          dfs(ref);
        }
      }
    }
    stack.pop();
    visitState.set(nodeId, 'visited');
  };

  for (const name of agentMap.keys()) {
    if (!visitState.has(name)) dfs(name);
  }

  if (cycles.length > 0) {
    for (const cycle of cycles) {
      findings.push({
        id: `CYCLE_${cycle.join('_')}`,
        category: 'GRAPH_INTEGRITY',
        severity: 'CRITICAL',
        title: `Composition cycle detected: ${cycle.join(' → ')}`,
        detail: 'Cyclic agent references cause infinite delegation loops and must fail validation before execution (Spec §3.1 & §6).',
        remediation: 'Break the cycle so delegation forms a directed acyclic graph (DAG).',
      });
    }
  } else if (tools.length > 0) {
    findings.push({
      id: 'DAG_ACYCLIC',
      category: 'GRAPH_INTEGRITY',
      severity: 'PASS',
      title: 'Acyclic internal agent graph (DAG verified)',
      detail: 'No internal delegation cycles detected.',
    });
  }

  // Positive check if no prompt injections or sly_data leaks were triggered
  if (!findings.some((f) => f.category === 'PROMPT_INJECTION')) {
    findings.push({
      id: 'CLEAN_INSTRUCTIONS',
      category: 'PROMPT_INJECTION',
      severity: 'PASS',
      title: 'Zero prompt-injection or key-exfiltration patterns found',
      detail: 'All agent instructions passed AgentWebShield lexical & policy boundary scans.',
    });
  }
  if (!findings.some((f) => f.category === 'SLY_DATA_PRIVACY')) {
    findings.push({
      id: 'SLY_DATA_ISOLATED',
      category: 'SLY_DATA_PRIVACY',
      severity: 'PASS',
      title: 'sly_data deny-by-default isolation verified',
      detail: 'No sensitive private-context fields or wildcards leak across boundaries.',
    });
  }

  // Score calculation
  let score = 100;
  for (const f of findings) {
    if (f.severity === 'CRITICAL') score -= 30;
    else if (f.severity === 'HIGH') score -= 15;
    else if (f.severity === 'WARN') score -= 5;
  }
  score = Math.max(0, Math.min(100, score));

  const mvpGatePassed = !findings.some((f) => f.severity === 'CRITICAL' || f.severity === 'HIGH');

  const auditedAt = new Date().toISOString();
  const receiptSha256 = await sha256Hex(
    JSON.stringify({
      networkName,
      frontMan,
      mvpGatePassed,
      score,
      findingIds: findings.map((f) => f.id),
      network,
    })
  );

  return {
    networkName,
    frontMan: frontSpec ? frontSpec.name : null,
    mvpGatePassed,
    score,
    findings,
    graph: { nodes, edges },
    slyDataMatrix,
    receiptSha256,
    auditedAt,
  };
}
