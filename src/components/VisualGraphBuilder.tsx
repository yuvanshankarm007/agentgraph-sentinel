import { useState } from 'react';
import { Globe, Plus, ShieldCheck, Trash2, Wrench } from 'lucide-react';
import type { AgentSpec, NetworkDefinition, ToolReference } from '../sentinel/types';

interface VisualGraphBuilderProps {
  network: NetworkDefinition;
  onApplyNetwork: (next: NetworkDefinition, reason: string) => void;
}

export function VisualGraphBuilder({ network, onApplyNetwork }: VisualGraphBuilderProps) {
  const tools = network.tools ?? [];
  const [selectedIdx, setSelectedIdx] = useState<number>(0);
  const [newAgentName, setNewAgentName] = useState<string>('');
  const [newPeerUrl, setNewPeerUrl] = useState<string>('./peers/commerce-arbiter/commerce_arbiter');
  const [newMcpUrl, setNewMcpUrl] = useState<string>('https://tools.example/mcp');
  const [newMcpTool, setNewMcpTool] = useState<string>('search_catalog');
  const [newSlyKey, setNewSlyKey] = useState<string>('');

  const safeIdx = selectedIdx < tools.length ? selectedIdx : 0;
  const activeAgent: AgentSpec | undefined = tools[safeIdx];

  const updateAgentAt = (idx: number, updater: (a: AgentSpec) => AgentSpec, reason: string) => {
    const next = structuredClone(network);
    if (!next.tools[idx]) return;
    next.tools[idx] = updater(next.tools[idx]);
    onApplyNetwork(next, reason);
  };

  const handleAddAgent = () => {
    const slug = (newAgentName.trim() || `specialist_${tools.length + 1}`)
      .toLowerCase()
      .replace(/[^a-z0-9_]+/g, '_');
    if (tools.some((t) => t.name === slug)) return;
    const next = structuredClone(network);
    next.tools.push({
      name: slug,
      function: {
        description: `Specialist capability ${slug}`,
        parameters: {
          type: 'object',
          properties: { request: { type: 'string', description: 'Task payload' } },
          required: ['request'],
        },
      },
      instructions: `Execute grounded ${slug} responsibilities cleanly.`,
      tools: [],
    });
    if (next.tools[0]) {
      next.tools[0].tools = [...(next.tools[0].tools ?? []), slug];
    }
    setNewAgentName('');
    setSelectedIdx(next.tools.length - 1);
    onApplyNetwork(next, `Added agent "${slug}" and wired from front_man`);
  };

  const handleDeleteAgent = (idx: number) => {
    if (tools.length <= 1) return;
    const removedName = tools[idx].name;
    const next = structuredClone(network);
    next.tools.splice(idx, 1);
    for (const ag of next.tools) {
      ag.tools = (ag.tools ?? []).filter((ref) => ref !== removedName);
    }
    setSelectedIdx(0);
    onApplyNetwork(next, `Removed agent "${removedName}"`);
  };

  const handleToggleChildRef = (targetName: string) => {
    if (!activeAgent) return;
    updateAgentAt(
      safeIdx,
      (ag) => {
        const current = ag.tools ?? [];
        const exists = current.some((r) => r === targetName);
        return {
          ...ag,
          tools: exists ? current.filter((r) => r !== targetName) : [...current, targetName],
        };
      },
      `Updated edges on "${activeAgent.name}"`
    );
  };

  const handleAddPeerRef = () => {
    if (!activeAgent || !newPeerUrl.trim()) return;
    const url = newPeerUrl.trim();
    updateAgentAt(
      safeIdx,
      (ag) => ({
        ...ag,
        tools: [...(ag.tools ?? []), url],
      }),
      `Wired peer "${url}" onto "${activeAgent.name}"`
    );
  };

  const handleAddMcpTool = () => {
    if (!activeAgent || !newMcpUrl.trim()) return;
    const descriptor: ToolReference = {
      url: newMcpUrl.trim(),
      tools: newMcpTool.trim() ? [newMcpTool.trim()] : ['default_tool'],
    };
    updateAgentAt(
      safeIdx,
      (ag) => ({
        ...ag,
        tools: [...(ag.tools ?? []), descriptor],
      }),
      `Attached MCP tool "${newMcpUrl.trim()}"`
    );
  };

  const handleRemoveToolAt = (toolIdx: number) => {
    if (!activeAgent) return;
    updateAgentAt(
      safeIdx,
      (ag) => ({
        ...ag,
        tools: (ag.tools ?? []).filter((_, i) => i !== toolIdx),
      }),
      `Removed capability from "${activeAgent.name}"`
    );
  };

  const handleAddSlyKey = () => {
    if (!activeAgent || !newSlyKey.trim()) return;
    const key = newSlyKey.trim();
    updateAgentAt(
      safeIdx,
      (ag) => {
        const existing = ag.allow?.to_downstream?.sly_data ?? [];
        if (existing.includes(key)) return ag;
        return {
          ...ag,
          allow: {
            ...(ag.allow ?? {}),
            to_downstream: {
              sly_data: [...existing, key],
            },
          },
        };
      },
      `Allowlisted sly_data "${key}" on "${activeAgent.name}"`
    );
    setNewSlyKey('');
  };

  const handleRemoveSlyKey = (key: string) => {
    if (!activeAgent) return;
    updateAgentAt(
      safeIdx,
      (ag) => ({
        ...ag,
        allow: {
          ...(ag.allow ?? {}),
          to_downstream: {
            sly_data: (ag.allow?.to_downstream?.sly_data ?? []).filter((k) => k !== key),
          },
        },
      }),
      `Removed sly_data "${key}" from "${activeAgent.name}"`
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* Network Execution Budget Sliders */}
      <div className="split-2">
        <div className="budget-box">
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5 }}>
            <span style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>max_steps Budget</span>
            <span className="mono" style={{ color: '#34d399', fontWeight: 700 }}>
              {network.max_steps ?? 0} steps
            </span>
          </div>
          <input
            type="range"
            min={2}
            max={40}
            value={network.max_steps ?? 16}
            onChange={(e) => {
              const next = structuredClone(network);
              next.max_steps = Number(e.target.value);
              onApplyNetwork(next, `Set max_steps = ${e.target.value}`);
            }}
          />
        </div>

        <div className="budget-box">
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5 }}>
            <span style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>max_execution_seconds</span>
            <span className="mono" style={{ color: '#22d3ee', fontWeight: 700 }}>
              {network.max_execution_seconds ?? 0}s
            </span>
          </div>
          <input
            type="range"
            min={5}
            max={120}
            step={5}
            value={network.max_execution_seconds ?? 45}
            onChange={(e) => {
              const next = structuredClone(network);
              next.max_execution_seconds = Number(e.target.value);
              onApplyNetwork(next, `Set max_execution_seconds = ${e.target.value}s`);
            }}
          />
        </div>
      </div>

      {/* Add Agent Bar */}
      <div style={{ display: 'flex', gap: 8 }}>
        <input
          type="text"
          aria-label="New agent name"
          placeholder="new_agent_name (e.g. policy_verifier)"
          value={newAgentName}
          onChange={(e) => setNewAgentName(e.target.value)}
        />
        <button type="button" className="btn btn-primary" onClick={handleAddAgent}>
          <Plus size={13} />
          Add Agent
        </button>
      </div>

      {/* Agent Selector Pills */}
      <div className="file-tabs">
        {tools.map((ag, idx) => (
          <button
            key={`${ag.name}-${idx}`}
            type="button"
            className={`file-tab ${idx === safeIdx ? 'active' : ''}`}
            onClick={() => setSelectedIdx(idx)}
          >
            {idx === 0 ? '★ ' : ''}
            {ag.name} ({(ag.tools ?? []).length})
          </button>
        ))}
      </div>

      {/* Selected Agent Inspector */}
      {activeAgent && (
        <div className="builder-inspector">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <span className="mono" style={{ fontWeight: 700, color: '#6ee7b7', fontSize: 13 }}>
              Agent: {activeAgent.name} {safeIdx === 0 ? '(front_man)' : ''}
            </span>
            {tools.length > 1 && (
              <button
                type="button"
                className="btn btn-danger btn-xs"
                onClick={() => handleDeleteAgent(safeIdx)}
              >
                <Trash2 size={12} />
                Remove
              </button>
            )}
          </div>

          <div className="field">
            <label htmlFor="ag-desc">Function Description (JSON Schema)</label>
            <input
              id="ag-desc"
              type="text"
              value={activeAgent.function?.description ?? ''}
              onChange={(e) =>
                updateAgentAt(
                  safeIdx,
                  (ag) => ({
                    ...ag,
                    function: { ...(ag.function ?? {}), description: e.target.value },
                  }),
                  `Updated description for "${activeAgent.name}"`
                )
              }
            />
          </div>

          <div className="field">
            <label htmlFor="ag-instr">Agent Instructions (System Prompt)</label>
            <textarea
              id="ag-instr"
              rows={3}
              value={activeAgent.instructions ?? ''}
              onChange={(e) =>
                updateAgentAt(
                  safeIdx,
                  (ag) => ({ ...ag, instructions: e.target.value }),
                  `Updated instructions for "${activeAgent.name}"`
                )
              }
            />
          </div>

          <div>
            <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
              Delegate to Internal Agents
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {tools
                .filter((other) => other.name !== activeAgent.name)
                .map((other) => {
                  const wired = (activeAgent.tools ?? []).includes(other.name);
                  return (
                    <button
                      key={other.name}
                      type="button"
                      className={`btn btn-xs ${wired ? 'btn-primary' : ''}`}
                      onClick={() => handleToggleChildRef(other.name)}
                    >
                      {wired ? '✓ ' : '+ '}
                      {other.name}
                    </button>
                  );
                })}
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="field">
              <label>Wire Peer Network URL</label>
              <div style={{ display: 'flex', gap: 6 }}>
                <input
                  type="text"
                  value={newPeerUrl}
                  onChange={(e) => setNewPeerUrl(e.target.value)}
                />
                <button type="button" className="btn btn-xs" onClick={handleAddPeerRef}>
                  <Globe size={12} />
                  Link
                </button>
              </div>
            </div>

            <div className="field">
              <label>Attach Grounded MCP Tool</label>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                <input
                  type="text"
                  value={newMcpUrl}
                  onChange={(e) => setNewMcpUrl(e.target.value)}
                  placeholder="https://.../mcp"
                  style={{ flex: '2 1 180px' }}
                />
                <input
                  type="text"
                  value={newMcpTool}
                  onChange={(e) => setNewMcpTool(e.target.value)}
                  placeholder="tool_name"
                  style={{ flex: '1 1 110px' }}
                />
                <button type="button" className="btn btn-xs" onClick={handleAddMcpTool}>
                  <Wrench size={12} />
                  Add
                </button>
              </div>
            </div>
          </div>

          {(activeAgent.tools ?? []).length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {(activeAgent.tools ?? []).map((ref, tIdx) => (
                <span key={tIdx} className="badge badge-cyan" style={{ gap: 6 }}>
                  <span className="mono">
                    {typeof ref === 'string' ? ref : `MCP:${ref.url} [${(ref.tools ?? []).join(',')}]`}
                  </span>
                  <button
                    type="button"
                    aria-label="Remove tool edge"
                    onClick={() => handleRemoveToolAt(tIdx)}
                    style={{
                      background: 'none',
                      border: 0,
                      color: '#fda4af',
                      cursor: 'pointer',
                      padding: 0,
                      fontWeight: 700,
                    }}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          )}

          <div>
            <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
              <ShieldCheck size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
              sly_data Downstream Allowlist (Deny-by-Default)
            </div>
            <div style={{ display: 'flex', gap: 6, marginBottom: 6 }}>
              <input
                type="text"
                placeholder="Allow field (e.g. audit_session_id)"
                value={newSlyKey}
                onChange={(e) => setNewSlyKey(e.target.value)}
              />
              <button type="button" className="btn btn-xs" onClick={handleAddSlyKey}>
                Allow Field
              </button>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {(activeAgent.allow?.to_downstream?.sly_data ?? []).map((k) => (
                <span key={k} className="badge badge-warn">
                  <span className="mono">{k}</span>
                  <button
                    type="button"
                    onClick={() => handleRemoveSlyKey(k)}
                    style={{
                      background: 'none',
                      border: 0,
                      color: '#fb7185',
                      cursor: 'pointer',
                      padding: 0,
                      marginLeft: 4,
                    }}
                  >
                    ×
                  </button>
                </span>
              ))}
              {(activeAgent.allow?.to_downstream?.sly_data ?? []).length === 0 && (
                <span className="badge badge-pass">Zero private fields forwarded (strict deny-by-default)</span>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
