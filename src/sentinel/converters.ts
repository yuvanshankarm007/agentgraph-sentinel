import type { AgentSpec, NetworkDefinition, ToolReference } from './types';

/**
 * Serializes a resolved MVP Profile 0.3 NetworkDefinition back into readable
 * Neuro SAN authoring `.hocon` format (Tenet 1 bidirectional interoperability).
 */
export function exportToNeuroSanHocon(network: NetworkDefinition): string {
  const lines: string[] = [
    '// Exported by AgentGraph Sentinel — Neuro SAN HOCON Authoring Format',
    '{',
  ];

  if (network.metadata?.description) {
    lines.push('  metadata {');
    lines.push(`    description = ${JSON.stringify(network.metadata.description)}`);
    if (network.metadata.sample_queries?.length) {
      lines.push(`    sample_queries = ${JSON.stringify(network.metadata.sample_queries)}`);
    }
    lines.push('  }');
  }

  if (network.llm_config?.model_name) {
    lines.push('  llm_config {');
    lines.push(`    model_name = ${JSON.stringify(network.llm_config.model_name)}`);
    lines.push('  }');
  }

  if (typeof network.max_steps === 'number') lines.push(`  max_steps = ${network.max_steps}`);
  if (typeof network.max_iterations === 'number') lines.push(`  max_iterations = ${network.max_iterations}`);
  if (typeof network.max_execution_seconds === 'number') {
    lines.push(`  max_execution_seconds = ${network.max_execution_seconds}`);
  }

  lines.push('  tools = [');
  for (const agent of network.tools ?? []) {
    lines.push('    {');
    lines.push(`      name = ${JSON.stringify(agent.name)}`);
    if (agent.function?.description) {
      lines.push('      function {');
      lines.push(`        description = ${JSON.stringify(agent.function.description)}`);
      if (agent.function.parameters) {
        lines.push(`        parameters = ${JSON.stringify(agent.function.parameters)}`);
      }
      lines.push('      }');
    }
    if (agent.instructions) {
      lines.push(`      instructions = ${JSON.stringify(agent.instructions)}`);
    }
    if (agent.tools) {
      lines.push(`      tools = ${JSON.stringify(agent.tools)}`);
    }
    if (agent.allow?.to_downstream?.sly_data) {
      lines.push('      allow {');
      lines.push(`        to_downstream { sly_data = ${JSON.stringify(agent.allow.to_downstream.sly_data)} }`);
      lines.push('      }');
    }
    lines.push('    },');
  }
  lines.push('  ]');
  lines.push('}');
  return lines.join('\n');
}

/**
 * Reverse-engineered from jcyn2004/airline-turnaround/.agents/skills/neuro-san-to-google-adk:
 * Translates a Neuro SAN NetworkDefinition into runnable Google ADK Python (`agent.py`)
 * preserving hierarchy (sub_agents), model_name, descriptions, and sly_data -> tool_context.state notes.
 */
export function exportToGoogleAdkPython(
  network: NetworkDefinition,
  networkName: string,
  frontMan: string
): string {
  const tools = network.tools ?? [];
  const agentMap = new Map<string, AgentSpec>(tools.map((t) => [t.name, t]));
  const model = network.llm_config?.model_name || 'gemini-2.5-flash';

  // Topological order (children before parents so Python variables are defined before sub_agents=[...])
  const ordered: AgentSpec[] = [];
  const visited = new Set<string>();
  const visit = (name: string) => {
    if (visited.has(name)) return;
    visited.add(name);
    const spec = agentMap.get(name);
    if (!spec) return;
    for (const ref of spec.tools ?? []) {
      if (typeof ref === 'string' && agentMap.has(ref)) {
        visit(ref);
      }
    }
    ordered.push(spec);
  };
  visit(frontMan);
  for (const t of tools) visit(t.name);

  const lines: string[] = [
    `"""Auto-generated Google ADK Python module from Neuro SAN network '${networkName}'."""`,
    'from google.adk.agents import Agent',
    '',
  ];

  const sanitizeVar = (name: string) => name.replace(/[^a-zA-Z0-9_]/g, '_');

  // Generate tool stubs for MCP / Peer endpoints
  const helperDefs: string[] = [];
  const helperNames = new Set<string>();

  const registerHelperTool = (ref: ToolReference): string => {
    if (typeof ref === 'string') {
      const fnName = `peer_${sanitizeVar(ref.split('/').pop() || 'peer')}`;
      if (!helperNames.has(fnName)) {
        helperNames.add(fnName);
        helperDefs.push(
          `def ${fnName}(request: str, tool_context=None) -> dict:\n` +
            `    """Delegate via Open Agentic Web peer URL: ${ref} (sly_data mapped to tool_context.state)."""\n` +
            `    return {"peer_url": ${JSON.stringify(ref)}, "status": "delegated", "request": request}\n`
        );
      }
      return fnName;
    }
    const fnName = `mcp_${sanitizeVar((ref.tools?.[0] || 'tool') + '_' + ref.url.replace(/^https?:\/\//, '').split('/')[0])}`;
    if (!helperNames.has(fnName)) {
      helperNames.add(fnName);
      helperDefs.push(
        `def ${fnName}(query: str) -> dict:\n` +
          `    """Grounded MCP capability at ${ref.url} (tools: ${(ref.tools ?? []).join(', ')})."""\n` +
          `    return {"mcp_url": ${JSON.stringify(ref.url)}, "query": query}\n`
      );
    }
    return fnName;
  };

  for (const ag of ordered) {
    for (const ref of ag.tools ?? []) {
      if (typeof ref !== 'string' || !agentMap.has(ref)) {
        registerHelperTool(ref);
      }
    }
  }

  if (helperDefs.length > 0) {
    lines.push(...helperDefs, '');
  }

  for (const ag of ordered) {
    const varName = sanitizeVar(ag.name);
    const subAgents: string[] = [];
    const fnTools: string[] = [];

    for (const ref of ag.tools ?? []) {
      if (typeof ref === 'string' && agentMap.has(ref)) {
        subAgents.push(sanitizeVar(ref));
      } else {
        fnTools.push(registerHelperTool(ref));
      }
    }

    const slyNote =
      ag.allow?.to_downstream?.sly_data && ag.allow.to_downstream.sly_data.length > 0
        ? `\\n[sly_data -> tool_context.state allowlist: ${ag.allow.to_downstream.sly_data.join(', ')}]`
        : '';

    lines.push(`${varName} = Agent(`);
    lines.push(`    name=${JSON.stringify(ag.name)},`);
    lines.push(`    model=${JSON.stringify(ag.llm_config?.model_name || model)},`);
    lines.push(`    description=${JSON.stringify(ag.function?.description || ag.description || ag.name)},`);
    lines.push(`    instruction=${JSON.stringify((ag.instructions || '') + slyNote)},`);
    if (subAgents.length > 0) {
      lines.push(`    sub_agents=[${subAgents.join(', ')}],`);
    }
    if (fnTools.length > 0) {
      lines.push(`    tools=[${fnTools.join(', ')}],`);
    }
    lines.push(')');
    lines.push('');
  }

  lines.push(`root_agent = ${sanitizeVar(frontMan)}`);
  return lines.join('\n');
}
