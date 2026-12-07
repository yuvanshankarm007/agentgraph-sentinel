import { load as loadYaml } from 'js-yaml';
import { sha256Sri } from './crypto';
import { resolveHoconNetwork } from './hoconParser';
import type {
  AgentManifest,
  AgentSpec,
  CompiledBundle,
  LinksMap,
  NetworkDefinition,
  SourceFormat,
  ToolReference,
} from './types';

export interface CompileOptions {
  networkName: string;
  brandName?: string;
  siteBaseUrl?: string;
  sourceFormat: SourceFormat;
  sourceText: string;
  defaultModel?: string;
  preservedLinks?: Record<string, string>;
}

interface AdkAgentNode {
  name: string;
  model?: string;
  description?: string;
  instruction?: string;
  instructions?: string;
  sub_agents?: Array<AdkAgentNode | string>;
  tools?: Array<string | Record<string, unknown>>;
  input_schema?: Record<string, unknown>;
}

interface ProductFindSwarmSpec {
  name?: string;
  description?: string;
  coordinator?: {
    name?: string;
    description?: string;
    instructions?: string;
    timeout_seconds?: number;
  };
  tiers?: Array<{
    tier?: number;
    name: string;
    description?: string;
    instructions?: string;
    inputs?: Record<string, unknown>;
    tools?: ToolReference[];
    delegates?: string[];
    private_context_allow?: string[];
  }>;
  links?: Record<string, string>;
  private_fields?: string[];
}

function sanitizeNetworkSlug(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || 'agent_network';
}

function defaultParametersSchema(description = 'User request or task input'): Record<string, unknown> {
  return {
    type: 'object',
    properties: {
      request: {
        type: 'string',
        description,
      },
    },
    required: ['request'],
  };
}

function detectFrontMan(network: NetworkDefinition): string {
  const tools = Array.isArray(network.tools) ? network.tools : [];
  if (tools.length === 0) return 'front_man';
  const referenced = new Set<string>();
  for (const agent of tools) {
    for (const ref of agent.tools ?? []) {
      if (typeof ref === 'string') referenced.add(ref);
    }
  }
  const topCandidate = tools.find((a) => !referenced.has(a.name));
  return topCandidate?.name ?? tools[0].name;
}

function convertGoogleAdkToNetwork(
  rawObj: Record<string, unknown>,
  defaultModel: string,
  warnings: string[]
): NetworkDefinition {
  const agents: AgentSpec[] = [];
  const seen = new Set<string>();

  const visit = (node: AdkAgentNode): string => {
    const name = sanitizeNetworkSlug(node.name || `agent_${agents.length + 1}`);
    if (seen.has(name)) return name;
    seen.add(name);

    const childRefs: ToolReference[] = [];
    for (const sub of node.sub_agents ?? []) {
      if (typeof sub === 'string') {
        childRefs.push(sanitizeNetworkSlug(sub));
      } else if (sub && typeof sub === 'object') {
        childRefs.push(visit(sub));
      }
    }

    for (const tool of node.tools ?? []) {
      if (typeof tool === 'string') {
        if (
          tool.startsWith('http://') ||
          tool.startsWith('https://') ||
          tool.startsWith('./') ||
          tool.startsWith('/')
        ) {
          childRefs.push(tool);
        } else {
          warnings.push(
            `Mapped ADK Python/function tool "${tool}" on agent "${name}" to an explicit link slot or MCP placeholder.`
          );
          childRefs.push(sanitizeNetworkSlug(tool));
        }
      } else if (tool && typeof tool === 'object' && typeof tool.url === 'string') {
        childRefs.push({
          url: tool.url,
          tools: Array.isArray(tool.tools) ? tool.tools.map(String) : undefined,
        });
      }
    }

    const spec: AgentSpec = {
      name,
      function: {
        description: node.description || `Google ADK agent ${name}`,
        parameters: node.input_schema || defaultParametersSchema(),
      },
      instructions: node.instruction || node.instructions || `Execute ${name} responsibilities faithfully.`,
      tools: childRefs,
    };

    if (node.model) {
      spec.llm_config = { model_name: node.model };
    }
    agents.push(spec);
    return name;
  };

  visit(rawObj as unknown as AdkAgentNode);
  // Ensure root/front_man appears first for readability
  if (agents.length > 1) {
    const root = agents.pop()!;
    agents.unshift(root);
  }

  return {
    metadata: {
      description: String(rawObj.description || 'Converted from Google ADK agent configuration'),
      converted_from: 'google-adk',
    },
    llm_config: {
      model_name: String(rawObj.model || defaultModel),
    },
    max_steps: 16,
    max_iterations: 6,
    max_execution_seconds: 45,
    max_attempts: 2,
    tools: agents,
  };
}

function convertProductFindSwarmToNetwork(
  rawObj: ProductFindSwarmSpec,
  defaultModel: string
): { network: NetworkDefinition; links: Record<string, string> } {
  const tiers = Array.isArray(rawObj.tiers) ? rawObj.tiers : [];
  const coordinatorName = sanitizeNetworkSlug(rawObj.coordinator?.name || 'sentinel_coordinator');
  const tierNames = tiers.map((t) => sanitizeNetworkSlug(t.name));

  const frontAgent: AgentSpec = {
    name: coordinatorName,
    function: {
      description:
        rawObj.coordinator?.description ||
        'Orchestrates multi-tier scouting, auditing, and risk-adjusted compilation.',
      parameters: defaultParametersSchema('Product search query, merchant URL, or policy check'),
    },
    instructions:
      rawObj.coordinator?.instructions ||
      'Coordinate Tier 1 scouts, Tier 2 auditors, and Tier 3 compilers. Never forward private user credentials or unallowlisted sly_data fields to external peers.',
    tools: tierNames,
    allow: {
      to_downstream: {
        sly_data: ['audit_session_id'],
      },
      from_downstream: {
        sly_data: ['verified_receipt_sha256'],
      },
    },
  };

  const tierAgents: AgentSpec[] = tiers.map((tier) => {
    const name = sanitizeNetworkSlug(tier.name);
    const props = tier.inputs || {
      request: { type: 'string', description: `Input for ${name}` },
    };
    const agent: AgentSpec = {
      name,
      function: {
        description: tier.description || `Tier ${tier.tier ?? 1} specialist agent ${name}`,
        parameters: {
          type: 'object',
          properties: props,
          required: Object.keys(props).slice(0, 1),
        },
      },
      instructions: tier.instructions || `Perform deterministic and grounded ${name} analysis.`,
      tools: [...(tier.delegates ?? []).map(sanitizeNetworkSlug), ...(tier.tools ?? [])],
    };

    if (tier.private_context_allow && tier.private_context_allow.length > 0) {
      agent.allow = {
        to_downstream: {
          sly_data: tier.private_context_allow,
        },
      };
    }
    return agent;
  });

  const slyProperties: Record<string, unknown> = {};
  for (const field of rawObj.private_fields ?? ['byok_api_key', 'user_max_budget_usd', 'audit_session_id']) {
    slyProperties[field] = { type: 'string', description: `Private context field: ${field}` };
  }

  return {
    network: {
      metadata: {
        description:
          rawObj.description ||
          'ProductFind-style multi-tier swarm compiled into portable Neuro SAN MVP Profile 0.3 JSON.',
        converted_from: 'productfind-swarm',
      },
      llm_config: { model_name: defaultModel },
      max_steps: 20,
      max_iterations: 8,
      max_execution_seconds: rawObj.coordinator?.timeout_seconds ?? 30,
      max_attempts: 2,
      sly_data_schema: {
        type: 'object',
        properties: slyProperties,
      },
      tools: [frontAgent, ...tierAgents],
    },
    links: rawObj.links ?? {},
  };
}

function collectPeerAndLinkMetadata(
  network: NetworkDefinition,
  explicitLinks: Record<string, string>
): {
  allowedPeers: string[];
  linkSlots: Record<string, { callers: string[] }>;
  linkLabels: Record<string, string>;
  linksForNetwork: Record<string, string>;
} {
  const internalNames = new Set((network.tools ?? []).map((a) => a.name));
  const linkSlots: Record<string, { callers: string[] }> = { ...(network.link_slots ?? {}) };
  const linkLabels: Record<string, string> = { ...(network.link_labels ?? {}) };
  const linksForNetwork: Record<string, string> = { ...explicitLinks };
  const allowedPeers = new Set<string>();

  for (const agent of network.tools ?? []) {
    for (const ref of agent.tools ?? []) {
      if (typeof ref === 'string') {
        if (ref.startsWith('http://') || ref.startsWith('https://')) {
          try {
            allowedPeers.add(new URL(ref).origin);
          } catch {
            // ignore malformed URL; auditor flags it
          }
        } else if (ref in linksForNetwork) {
          const url = linksForNetwork[ref];
          linkSlots[ref] = linkSlots[ref] ?? { callers: [] };
          if (!linkSlots[ref].callers.includes(agent.name)) {
            linkSlots[ref].callers.push(agent.name);
          }
          linkLabels[url] = ref.replace(/[_-]+/g, ' ');
          try {
            if (url.startsWith('http://') || url.startsWith('https://')) {
              allowedPeers.add(new URL(url).origin);
            }
          } catch {
            // auditor checks invalid links
          }
        } else if (!internalNames.has(ref) && linkSlots[ref]) {
          if (!linkSlots[ref].callers.includes(agent.name)) {
            linkSlots[ref].callers.push(agent.name);
          }
        }
      } else if (ref && typeof ref === 'object' && typeof ref.url === 'string') {
        try {
          if (ref.url.startsWith('http://') || ref.url.startsWith('https://')) {
            allowedPeers.add(new URL(ref.url).origin);
          }
        } catch {
          // auditor checks invalid MCP URLs
        }
      }
    }
  }

  return {
    allowedPeers: [...allowedPeers],
    linkSlots,
    linkLabels,
    linksForNetwork,
  };
}

interface CrewAiSpec {
  crew_name?: string;
  description?: string;
  process?: 'sequential' | 'hierarchical';
  manager_llm?: string;
  agents?: Array<{
    name?: string;
    role: string;
    goal?: string;
    backstory?: string;
    tools?: Array<string | Record<string, unknown>>;
    allow_delegation?: boolean;
  }>;
  tasks?: Array<{
    name?: string;
    description: string;
    agent: string;
    expected_output?: string;
  }>;
}

interface LangGraphSpec {
  graph_name?: string;
  description?: string;
  entry_point?: string;
  state_schema?: Record<string, unknown>;
  nodes?: Array<{
    id: string;
    description?: string;
    instructions?: string;
    tools?: Array<string | Record<string, unknown>>;
  }>;
  edges?: Array<{ from: string; to: string }>;
}

function convertCrewAiToNetwork(
  rawObj: CrewAiSpec,
  defaultModel: string,
  warnings: string[]
): NetworkDefinition {
  const crewAgents = Array.isArray(rawObj.agents) ? rawObj.agents : [];
  if (crewAgents.length === 0) {
    throw new Error('CrewAI config must contain an "agents" array with role/goal fields.');
  }

  const tasksByAgent = new Map<string, string[]>();
  for (const t of rawObj.tasks ?? []) {
    const slug = sanitizeNetworkSlug(t.agent || '');
    const list = tasksByAgent.get(slug) ?? [];
    list.push(`${t.description}${t.expected_output ? ` (Expected: ${t.expected_output})` : ''}`);
    tasksByAgent.set(slug, list);
  }

  const convertedAgents: AgentSpec[] = crewAgents.map((ca) => {
    const name = sanitizeNetworkSlug(ca.name || ca.role);
    const toolRefs: ToolReference[] = [];
    for (const tool of ca.tools ?? []) {
      if (typeof tool === 'string') {
        if (tool.startsWith('http://') || tool.startsWith('https://') || tool.startsWith('./')) {
          toolRefs.push(tool);
        } else {
          warnings.push(`Mapped CrewAI tool "${tool}" on "${name}" to link slot placeholder.`);
          toolRefs.push(sanitizeNetworkSlug(tool));
        }
      } else if (tool && typeof tool === 'object' && typeof tool.url === 'string') {
        toolRefs.push({
          url: tool.url,
          tools: Array.isArray(tool.tools) ? tool.tools.map(String) : undefined,
        });
      }
    }
    const taskLines = tasksByAgent.get(name) ?? [];
    const taskInstr = taskLines.length > 0 ? `\nAssigned Tasks:\n- ${taskLines.join('\n- ')}` : '';
    return {
      name,
      function: {
        description: `${ca.role}: ${ca.goal || 'Crew specialist'}`,
        parameters: defaultParametersSchema(`Input for ${ca.role}`),
      },
      instructions: `${ca.backstory || ca.goal || ca.role}${taskInstr}`.trim(),
      tools: toolRefs,
    };
  });

  const childNames = convertedAgents.map((a) => a.name);
  const manager: AgentSpec = {
    name: 'crew_manager',
    function: {
      description:
        rawObj.description || `CrewAI ${rawObj.process || 'hierarchical'} coordinator orchestrating ${childNames.join(', ')}.`,
      parameters: defaultParametersSchema(),
    },
    instructions: `Coordinate CrewAI specialists (${childNames.join(', ')}) cleanly and return grounded results.`,
    tools: childNames,
  };

  return {
    metadata: {
      description: rawObj.description || 'Converted from CrewAI agents/tasks configuration',
      converted_from: 'crewai',
    },
    llm_config: { model_name: rawObj.manager_llm || defaultModel },
    max_steps: 18,
    max_iterations: 6,
    max_execution_seconds: 45,
    max_attempts: 2,
    tools: [manager, ...convertedAgents],
  };
}

function convertLangGraphToNetwork(
  rawObj: LangGraphSpec,
  defaultModel: string,
  warnings: string[]
): NetworkDefinition {
  const nodes = Array.isArray(rawObj.nodes) ? rawObj.nodes : [];
  if (nodes.length === 0) {
    throw new Error('LangGraph spec must contain a "nodes" array.');
  }

  const edgesByFrom = new Map<string, string[]>();
  for (const edge of rawObj.edges ?? []) {
    if (!edge.from || !edge.to || edge.to === 'END' || edge.from === 'START') continue;
    const fromSlug = sanitizeNetworkSlug(edge.from);
    const toSlug = sanitizeNetworkSlug(edge.to);
    const arr = edgesByFrom.get(fromSlug) ?? [];
    if (!arr.includes(toSlug)) arr.push(toSlug);
    edgesByFrom.set(fromSlug, arr);
  }

  const entrySlug = rawObj.entry_point ? sanitizeNetworkSlug(rawObj.entry_point) : sanitizeNetworkSlug(nodes[0].id);
  const orderedNodes = [...nodes].sort((a, b) => {
    const sa = sanitizeNetworkSlug(a.id);
    const sb = sanitizeNetworkSlug(b.id);
    if (sa === entrySlug) return -1;
    if (sb === entrySlug) return 1;
    return 0;
  });

  const agents: AgentSpec[] = orderedNodes.map((n) => {
    const name = sanitizeNetworkSlug(n.id);
    const toolRefs: ToolReference[] = [...(edgesByFrom.get(name) ?? [])];
    for (const tool of n.tools ?? []) {
      if (typeof tool === 'string') {
        if (tool.startsWith('http://') || tool.startsWith('https://') || tool.startsWith('./')) {
          toolRefs.push(tool);
        } else {
          warnings.push(`Mapped LangGraph node tool "${tool}" on "${name}" to link slot placeholder.`);
          toolRefs.push(sanitizeNetworkSlug(tool));
        }
      } else if (tool && typeof tool === 'object' && typeof tool.url === 'string') {
        toolRefs.push({
          url: tool.url,
          tools: Array.isArray(tool.tools) ? tool.tools.map(String) : undefined,
        });
      }
    }
    return {
      name,
      function: {
        description: n.description || `LangGraph node ${name}`,
        parameters: defaultParametersSchema(`State payload for ${name}`),
      },
      instructions: n.instructions || `Execute LangGraph node "${name}" state transition cleanly.`,
      tools: toolRefs,
    };
  });

  return {
    metadata: {
      description: rawObj.description || 'Converted from LangGraph StateGraph DAG',
      converted_from: 'langgraph',
    },
    llm_config: { model_name: defaultModel },
    max_steps: 18,
    max_iterations: 6,
    max_execution_seconds: 45,
    max_attempts: 2,
    ...(rawObj.state_schema
      ? { sly_data_schema: { type: 'object', properties: rawObj.state_schema } }
      : {}),
    tools: agents,
  };
}

export async function compileToMvpBundle(options: CompileOptions): Promise<CompiledBundle> {
  const networkName = sanitizeNetworkSlug(options.networkName);
  const defaultModel = options.defaultModel || 'gpt-4o-mini';
  const warnings: string[] = [];
  let resolvedSubstitutions: string[] = [];
  let network: NetworkDefinition;
  let explicitLinks: Record<string, string> = { ...(options.preservedLinks ?? {}) };

  if (options.sourceFormat === 'neuro-san-hocon') {
    const res = resolveHoconNetwork(options.sourceText);
    resolvedSubstitutions = res.resolvedSubstitutions;
    warnings.push(...res.warnings);
    network = res.data as unknown as NetworkDefinition;
  } else if (options.sourceFormat === 'resolved-json') {
    const parsed = JSON.parse(options.sourceText) as NetworkDefinition;
    network = parsed;
  } else if (options.sourceFormat === 'google-adk') {
    const loaded = loadYaml(options.sourceText);
    if (!loaded || typeof loaded !== 'object' || Array.isArray(loaded)) {
      throw new Error('Google ADK source must be a YAML or JSON object with name/sub_agents.');
    }
    network = convertGoogleAdkToNetwork(loaded as Record<string, unknown>, defaultModel, warnings);
  } else if (options.sourceFormat === 'crewai') {
    const loaded = loadYaml(options.sourceText);
    if (!loaded || typeof loaded !== 'object' || Array.isArray(loaded)) {
      throw new Error('CrewAI source must be a YAML or JSON object with agents/tasks.');
    }
    network = convertCrewAiToNetwork(loaded as CrewAiSpec, defaultModel, warnings);
  } else if (options.sourceFormat === 'langgraph') {
    const loaded = loadYaml(options.sourceText);
    if (!loaded || typeof loaded !== 'object' || Array.isArray(loaded)) {
      throw new Error('LangGraph source must be a JSON or YAML object with nodes/edges.');
    }
    network = convertLangGraphToNetwork(loaded as LangGraphSpec, defaultModel, warnings);
  } else {
    let loaded: unknown;
    try {
      loaded = JSON.parse(options.sourceText);
    } catch {
      loaded = loadYaml(options.sourceText);
    }
    if (!loaded || typeof loaded !== 'object' || Array.isArray(loaded)) {
      throw new Error('ProductFind Swarm source must be a JSON or YAML object.');
    }
    const converted = convertProductFindSwarmToNetwork(loaded as ProductFindSwarmSpec, defaultModel);
    network = converted.network;
    explicitLinks = { ...explicitLinks, ...converted.links };
  }

  if (!Array.isArray(network.tools)) {
    throw new Error('Compiled network must contain a top-level "tools" array of agent definitions.');
  }

  // Ensure default model and finite bounds if missing? Keep original when explicitly testing missing bounds?
  // Note: If source format is transpiled (ADK / ProductFind), we populate bounds; for raw HOCON/JSON we preserve them so the auditor can flag missing bounds!
  const frontMan = detectFrontMan(network);
  const { allowedPeers, linkSlots, linkLabels, linksForNetwork } = collectPeerAndLinkMetadata(
    network,
    explicitLinks
  );

  if (Object.keys(linkSlots).length > 0 && !network.link_slots) {
    network.link_slots = linkSlots;
  }
  if (Object.keys(linkLabels).length > 0 && !network.link_labels) {
    network.link_labels = linkLabels;
  }

  const brand =
    options.brandName ||
    networkName
      .split(/[_-]+/)
      .map((s) => s.charAt(0).toUpperCase() + s.slice(1))
      .join(' ');

  const siteBase = (options.siteBaseUrl || '').replace(/\/+$/, '');

  const manifest: AgentManifest = {
    brand,
    networks: [
      {
        name: networkName,
        front_man: frontMan,
        hocon: `./${networkName}.network.json`,
        description:
          network.metadata?.description || `Open Agentic Web network ${networkName}`,
        tags: ['mvp-profile-0.3', options.sourceFormat, 'static'],
        sample_queries: network.metadata?.sample_queries || [
          `Run ${frontMan} on a sample task`,
        ],
      },
    ],
    llm_router: {
      base_url: 'https://api.otari.ai/api/v1',
      mock: true,
      byok_router: 'https://api.otari.ai/api/v1',
      mock_router: 'sandbox://deterministic-local',
    },
    allowed_peers: allowedPeers,
    peer_policy: {
      mode: 'open',
      deny_origins: [],
      note: 'Peer sites execute in caller browser after explicit user consent; BYOK keys never leave caller origin.',
    },
    agent_mcp: {
      protocol: 'nsdeploy-agent-mcp/v1',
      network: networkName,
      front_man: frontMan,
      available: false,
      reason: 'Static CORS-enabled Open Agentic Web bundle; browser runtime executes locally.',
    },
    theme: { primary: '#10b981' },
    linking: {
      protocol: 'nsdeploy-link/v1',
      exports: [
        {
          network: networkName,
          front_man: frontMan,
          aliases: [networkName, frontMan],
          url: siteBase ? `${siteBase}/${networkName}` : `./${networkName}`,
        },
      ],
      imports: Object.entries(linkSlots).map(([ref, slot]) => ({
        network: networkName,
        reference: ref,
        callers: slot.callers,
        status: ref in linksForNetwork ? 'linked' : 'pending',
        ...(ref in linksForNetwork ? { target: linksForNetwork[ref] } : {}),
      })),
      link_updates: { mode: 'browser-local' },
    },
    deployment: {
      mode: 'static',
      self_contained_runtime: true,
      browser_mock: true,
      direct_byok: true,
      direct_mcp_requires_cors: true,
      public_mcp_facade: false,
    },
  };

  const links: LinksMap = {
    version: 1,
    networks: {
      [networkName]: linksForNetwork,
    },
  };

  const agentCard: Record<string, unknown> = {
    name: brand,
    description: network.metadata?.description || `Open Agentic Web network ${networkName}`,
    url: siteBase || `./${networkName}`,
    version: '0.3.0',
    capabilities: {
      streaming: false,
      pushNotifications: false,
      stateTransitionHistory: true,
    },
    defaultInputModes: ['text/plain', 'application/json'],
    defaultOutputModes: ['text/plain', 'application/json'],
    skills: (network.tools ?? []).map((ag) => ({
      id: ag.name,
      name: ag.name,
      description: ag.function?.description || ag.description || ag.name,
    })),
    openAgenticWeb: {
      profile: 'mvp-0.3',
      manifest: './agent-manifest.json',
      network: `./${networkName}.network.json`,
      front_man: frontMan,
    },
  };

  const corsHeadersJson = JSON.stringify(
    {
      headers: [
        {
          source: '/(agent-manifest\\.json|links\\.json|.*\\.network\\.json|\\.well-known/.*|bridge/.*)',
          headers: [
            { key: 'Access-Control-Allow-Origin', value: '*' },
            { key: 'Access-Control-Allow-Methods', value: 'GET, OPTIONS' },
          ],
        },
      ],
    },
    null,
    2
  );

  const [manifestSha256, networkSha256, linksSha256] = await Promise.all([
    sha256Sri(JSON.stringify(manifest, null, 2)),
    sha256Sri(JSON.stringify(network, null, 2)),
    sha256Sri(JSON.stringify(links, null, 2)),
  ]);

  return {
    networkName,
    frontMan,
    sourceFormat: options.sourceFormat,
    manifest,
    network,
    links,
    agentCard,
    corsHeadersJson,
    sriDigests: {
      manifestSha256,
      networkSha256,
      linksSha256,
    },
    resolvedSubstitutions,
    warnings,
  };
}
