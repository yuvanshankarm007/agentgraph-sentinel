export type SourceFormat =
  | 'neuro-san-hocon'
  | 'google-adk'
  | 'productfind-swarm'
  | 'crewai'
  | 'langgraph'
  | 'resolved-json';

export interface McpToolDescriptor {
  url: string;
  tools?: string[];
}

export type ToolReference = string | McpToolDescriptor;

export interface AllowRules {
  connectivity?: string[];
  to_downstream?: {
    sly_data?: string[];
  };
  from_downstream?: {
    sly_data?: string[];
    messages?: boolean;
  };
  to_upstream?: {
    sly_data?: string[];
  };
  to_tracing?: {
    sly_data?: string[];
  };
}

export interface AgentFunctionSpec {
  description?: string;
  parameters?: Record<string, unknown>;
  sly_data_schema?: Record<string, unknown>;
  sly_data_output_schema?: Record<string, unknown>;
}

export interface AgentSpec {
  name: string;
  function?: AgentFunctionSpec;
  description?: string;
  instructions?: string;
  tools?: ToolReference[];
  class?: string;
  toolbox?: string;
  llm_config?: {
    model_name?: string;
    temperature?: number;
    fallbacks?: Array<{ model_name?: string }>;
  };
  allow?: AllowRules;
  max_steps?: number;
  max_iterations?: number;
  max_execution_seconds?: number;
  max_attempts?: number;
  display_as?: string;
}

export interface NetworkDefinition {
  metadata?: {
    description?: string;
    sample_queries?: string[];
    tags?: string[];
    [key: string]: unknown;
  };
  llm_config?: {
    model_name?: string;
    fallbacks?: Array<{ model_name?: string }>;
  };
  commondefs?: {
    replacement_strings?: Record<string, string>;
    replacement_values?: Record<string, unknown>;
  };
  max_steps?: number;
  max_iterations?: number;
  max_execution_seconds?: number;
  max_attempts?: number;
  sly_data_schema?: Record<string, unknown>;
  link_slots?: Record<string, { callers: string[] }>;
  link_labels?: Record<string, string>;
  tools: AgentSpec[];
  deployment?: Record<string, unknown>;
}

export interface ManifestNetworkEntry {
  name: string;
  front_man: string;
  hocon: string;
  description?: string;
  tags?: string[];
  sample_queries?: string[];
}

export interface AgentManifest {
  brand: string;
  networks: ManifestNetworkEntry[];
  llm_router: {
    base_url: string;
    mock: boolean;
    byok_router?: string;
    mock_router?: string;
  };
  allowed_peers: string[];
  peer_policy: {
    mode: 'open' | 'allowlist';
    deny_origins: string[];
    note?: string;
  };
  agent_mcp?: Record<string, unknown>;
  theme?: { primary: string };
  linking?: Record<string, unknown>;
  deployment?: Record<string, unknown>;
}

export interface LinksMap {
  version: 1;
  networks: Record<string, Record<string, string>>;
}

export interface CompiledBundle {
  networkName: string;
  frontMan: string;
  sourceFormat: SourceFormat;
  manifest: AgentManifest;
  network: NetworkDefinition;
  links: LinksMap;
  agentCard: Record<string, unknown>;
  corsHeadersJson: string;
  sriDigests: {
    manifestSha256: string;
    networkSha256: string;
    linksSha256: string;
  };
  resolvedSubstitutions: string[];
  warnings: string[];
}

export type AuditSeverity = 'CRITICAL' | 'HIGH' | 'WARN' | 'PASS';

export type AuditCategory =
  | 'GRAPH_INTEGRITY'
  | 'SPEC_CONFORMANCE'
  | 'SLY_DATA_PRIVACY'
  | 'PROMPT_INJECTION'
  | 'EXECUTION_BOUNDS'
  | 'CORS_ORIGIN';

export interface AuditFinding {
  id: string;
  category: AuditCategory;
  severity: AuditSeverity;
  title: string;
  detail: string;
  agentName?: string;
  remediation?: string;
}

export interface AuditReport {
  networkName: string;
  frontMan: string | null;
  mvpGatePassed: boolean;
  score: number;
  findings: AuditFinding[];
  graph: {
    nodes: Array<{
      id: string;
      kind: 'front_man' | 'agent' | 'peer' | 'mcp' | 'link_slot' | 'missing';
      label: string;
      hasSchema: boolean;
      toolCount: number;
    }>;
    edges: Array<{
      from: string;
      to: string;
      kind: 'internal' | 'peer' | 'mcp' | 'link_slot' | 'missing';
      slyDataAllowed: string[];
    }>;
  };
  slyDataMatrix: Array<{
    agent: string;
    target: string;
    targetKind: string;
    forwardedFields: string[];
    risk: 'SAFE' | 'DENY_BY_DEFAULT' | 'LEAK_RISK';
  }>;
  receiptSha256: string;
  auditedAt: string;
}

export interface RouterConfig {
  mode: 'sandbox-mock' | 'byok';
  baseUrl: string;
  model: string;
  apiKey: string;
  label: string;
}

export interface ExecutionTraceEvent {
  id: string;
  timestamp: string;
  step: number;
  kind:
    | 'VALIDATE'
    | 'ROUTER_SELECT'
    | 'CONSENT_PROMPT'
    | 'CONSENT_GRANTED'
    | 'CONSENT_DENIED'
    | 'AGENT_CALL'
    | 'PEER_FETCH'
    | 'SLY_DATA_FILTER'
    | 'MCP_CALL'
    | 'BUDGET_STOP'
    | 'SECURITY_BLOCK'
    | 'RESPONSE';
  actor: string;
  target?: string;
  origin?: string;
  detail: string;
  slyDataSnapshot?: {
    callerKeys: string[];
    forwardedKeys: string[];
    strippedKeys: string[];
    byokKeyPresentAtPeer: boolean;
  };
  durationMs?: number;
}

export interface ConsentRequest {
  id: string;
  targetOrigin: string;
  peerUrl: string;
  networkName: string;
  purpose: string;
  payloadPreview: string;
  auditSummary?: {
    passed: boolean;
    criticalCount: number;
    highCount: number;
  };
}

export interface CruseTableComponent {
  id: string;
  kind: 'table';
  title: string;
  columns: string[];
  rows: string[][];
}

export interface CruseChartComponent {
  id: string;
  kind: 'chart';
  title: string;
  chartType: 'bar';
  unit: string;
  labels: string[];
  values: number[];
  summary: string;
}

export interface CruseInfoComponent {
  id: string;
  kind: 'info';
  title: string;
  fields: Record<string, string>;
}

export type CruseComponent = CruseTableComponent | CruseChartComponent | CruseInfoComponent;

export interface SiteActionSpec {
  name: string;
  purpose: string;
  effect: 'read' | 'write';
  origin: string;
  parameters: Record<string, unknown>;
}

export interface SiteActionReceipt {
  action: string;
  effect: 'read' | 'write';
  status: 'CONFIRMED_SUCCESS' | 'DENIED_BY_USER' | 'UNKNOWN_OUTCOME_TIMEOUT';
  requestId: string;
  detail: string;
  executedAt: string;
}


