import { useState } from 'react';
import { BrainCircuit, CheckCircle2, GitBranch, ListTree, Terminal, Wand2 } from 'lucide-react';
import type { CognitiveAnalysisReport } from '../sentinel/reasoningEngine';
import type { NetworkDefinition } from '../sentinel/types';

interface CognitiveReasoningHubProps {
  reasoning: CognitiveAnalysisReport;
  onAdoptTotBranch: (network: NetworkDefinition, strategyName: string) => void;
}

type ReasoningMode = 'tot' | 'react' | 'cot';

export function CognitiveReasoningHub({ reasoning, onAdoptTotBranch }: CognitiveReasoningHubProps) {
  const [mode, setMode] = useState<ReasoningMode>('tot');

  return (
    <section className="panel">
      <div className="panel-head">
        <h2 className="panel-title">
          <BrainCircuit size={15} color="#22d3ee" />
          Cognitive Reasoning Hub (ToT · ReAct · CoT)
        </h2>
        <div className="file-tabs">
          <button
            type="button"
            className={`file-tab ${mode === 'tot' ? 'active' : ''}`}
            onClick={() => setMode('tot')}
          >
            <GitBranch size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
            Tree-of-Thoughts ({reasoning.totBranches.length})
          </button>
          <button
            type="button"
            className={`file-tab ${mode === 'react' ? 'active' : ''}`}
            onClick={() => setMode('react')}
          >
            <Terminal size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
            ReAct Trace ({reasoning.reactTrace.length})
          </button>
          <button
            type="button"
            className={`file-tab ${mode === 'cot' ? 'active' : ''}`}
            onClick={() => setMode('cot')}
          >
            <ListTree size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
            Chain-of-Thought ({reasoning.cotSteps.length})
          </button>
        </div>
      </div>

      <div className="panel-body">
        {mode === 'tot' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="receipt-strip" style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
              <span>
                <strong>Tree-of-Thoughts Multi-Branch Architecture Search:</strong> evaluates real mutations against AgentWebShield, prunes unsafe paths, and ranks optimal V(s).
              </span>
              <span className="mono" style={{ color: '#6ee7b7' }}>
                Winner: {reasoning.optimalBranchId}
              </span>
            </div>

            <div className="split-2">
              {reasoning.totBranches.map((branch) => (
                <div
                  key={branch.id}
                  className={`finding-card ${
                    branch.isOptimal ? 'PASS' : branch.isPruned ? 'CRITICAL' : 'WARN'
                  }`}
                  style={{
                    opacity: branch.isPruned ? 0.78 : 1,
                    background: branch.isOptimal
                      ? 'linear-gradient(135deg, rgba(16, 185, 129, 0.12), rgba(15, 22, 38, 0.95))'
                      : undefined,
                  }}
                >
                  <div className="finding-top">
                    <span style={{ textDecoration: branch.isPruned ? 'line-through' : 'none' }}>
                      {branch.strategyName}
                    </span>
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                      <span
                        className={`badge ${
                          branch.isOptimal
                            ? 'badge-pass'
                            : branch.isPruned
                              ? 'badge-fail'
                              : 'badge-cyan'
                        }`}
                      >
                        {branch.isOptimal
                          ? 'OPTIMAL LEAF'
                          : branch.isPruned
                            ? 'PRUNED'
                            : 'VIABLE'}
                      </span>
                      <span className="badge mono">V(s)={branch.heuristicValue.toFixed(2)}</span>
                    </div>
                  </div>

                  <div className="finding-body">{branch.summary}</div>

                  {branch.pruneReason && (
                    <div className="finding-body" style={{ color: '#fda4af' }}>
                      {branch.pruneReason}
                    </div>
                  )}

                  <div
                    style={{
                      marginTop: 8,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                    }}
                  >
                    <span className="mono" style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                      Score: {branch.resultingScore}/100 · Diffs: {branch.changesCount} · Gate:{' '}
                      {branch.mvpGateAfter ? 'PASS' : 'BLOCK'}
                    </span>
                    {!branch.isPruned && (
                      <button
                        type="button"
                        className={`btn btn-xs ${branch.isOptimal ? 'btn-primary' : ''}`}
                        onClick={() => onAdoptTotBranch(branch.previewNetwork, branch.strategyName)}
                      >
                        <Wand2 size={11} />
                        Adopt Branch
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {mode === 'react' && (
          <div className="timeline">
            {reasoning.reactTrace.map((step) => (
              <div
                key={step.stepIndex}
                className={`timeline-node ${step.status === 'BLOCKED' ? 'is-block' : ''}`}
              >
                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    justifyContent: 'space-between',
                    gap: 6,
                    marginBottom: 6,
                  }}
                >
                  <span className="mono" style={{ fontSize: 12, fontWeight: 700, color: '#67e8f9' }}>
                    Step #{step.stepIndex} · {step.actionName}
                  </span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <span className="badge badge-cyan">
                      Grounded {(step.groundedness * 100).toFixed(0)}%
                    </span>
                    <span className={`badge ${step.status === 'OK' ? 'badge-pass' : 'badge-fail'}`}>
                      {step.status}
                    </span>
                  </div>
                </div>

                <div style={{ fontSize: 12, color: 'var(--text)', marginBottom: 4 }}>
                  <strong style={{ color: '#a78bfa' }}>Thought:</strong> {step.thought}
                </div>
                <div className="receipt-strip" style={{ marginBottom: 4 }}>
                  <strong>Action:</strong> {step.actionName}({step.actionArgs})
                </div>
                <div style={{ fontSize: 12, color: step.status === 'OK' ? '#6ee7b7' : '#fda4af' }}>
                  <strong>Observation:</strong> {step.observation}
                </div>
              </div>
            ))}
          </div>
        )}

        {mode === 'cot' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {reasoning.cotSteps.map((step) => (
              <div
                key={step.stepNumber}
                className={`finding-card ${step.status === 'PASS' ? 'PASS' : 'CRITICAL'}`}
              >
                <div className="finding-top">
                  <span style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                    <CheckCircle2
                      size={14}
                      color={step.status === 'PASS' ? '#10b981' : '#f43f5e'}
                    />
                    {step.stepNumber}. {step.title}
                  </span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <span className="badge">{step.specRef}</span>
                    <span className={`badge ${step.status === 'PASS' ? 'badge-pass' : 'badge-fail'}`}>
                      {(step.confidence * 100).toFixed(0)}% conf
                    </span>
                  </div>
                </div>
                <div className="finding-body">{step.reasoning}</div>
                <div className="receipt-strip" style={{ marginTop: 6 }}>
                  <strong>Evidence:</strong> {step.evidence}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
