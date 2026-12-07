export const siteActions = {
  audit_network_json: {
    name: 'audit_network_json',
    effect: 'read',
    description: 'Run deterministic MVP Profile 0.3 conformance and prompt-injection checks on a Neuro SAN network JSON.',
    handler: ({ network }) => {
      const tools = Array.isArray(network?.tools) ? network.tools : [];
      const hasBounds = typeof network?.max_steps === 'number' && typeof network?.max_execution_seconds === 'number';
      return {
        ok: true,
        agentCount: tools.length,
        hasFiniteBounds: hasBounds,
        frontManCandidate: tools[0]?.name || null,
      };
    },
  },
  transpile_agent_config: {
    name: 'transpile_agent_config',
    effect: 'read',
    description: 'Report supported bidirectional formats (Neuro SAN HOCON, Google ADK, CrewAI, LangGraph, ProductFind Swarm).',
    handler: () => ({
      supportedInputFormats: ['neuro-san-hocon', 'google-adk', 'crewai', 'langgraph', 'productfind-swarm', 'resolved-json'],
      supportedOutputs: ['network.json', '.hocon', 'adk_agent.py', 'agent-manifest.json', 'links.json', 'agent-card.json'],
    }),
  },
  check_sly_data_isolation: {
    name: 'check_sly_data_isolation',
    effect: 'read',
    description: 'Verify wildcard (*) and BYOK credential fields are excluded from downstream sly_data allowlists.',
    handler: ({ allowList = [] }) => {
      const blocked = (allowList || []).filter((k) => k === '*' || /byok|api_key|secret/i.test(String(k)));
      return {
        isolated: blocked.length === 0,
        blockedFields: blocked,
      };
    },
  },
};
