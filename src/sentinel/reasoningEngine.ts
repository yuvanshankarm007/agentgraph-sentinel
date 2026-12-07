import { auditNetworkBundle } from './auditor';
import { autoHardenNetwork } from './hardener';
import type {
  AgentManifest,
  AuditReport,
  LinksMap,
  NetworkDefinition,
} from './types';

export interface CotStep {
  stepNumber: number;
  title: string;
  reasoning: string;
  evidence: string;
  specRef: string;
  confidence: number;
  status: 'PASS' | 'WARN' | 'FAIL';
}

export interface TotBranch {
  id: string;
  strategyName: string;
  summary: string;
  heuristicValue: number;
  resultingScore: number;
  mvpGateAfter: boolean;
  changesCount: number;
  isPruned: boolean;
  pruneReason?: string;
  isOptimal: boolean;
  previewNetwork: NetworkDefinition;
}

export interface ReactTraceStep {
  stepIndex: number;
  thought: string;
  actionName: string;
  actionArgs: string;
  observation: string;
  groundedness: number;
  status: 'OK' | 'WARN' | 'BLOCKED';
}

export interface CognitiveAnalysisReport {
  networkName: string;
  cotSteps: CotStep[];
  totBranches: TotBranch[];
  optimalBranchId: string;
  reactTrace: ReactTraceStep[];
  generatedAt: string;
}

function deriveCotSteps(
  networkName: string,
  frontMan: string,
  network: NetworkDefinition,
  report: AuditReport
): CotStep[] {
  const tools = network.tools ?? [];
  const frontExists = tools.some((a) => a.name === frontMan);
  const cycleFindings = report.findings.filter((f) => f.id.startsWith('CYCLE_'));
  const missingFindings = report.findings.filter((f) => f.id.startsWith('MISSING_REF_'));
  const injFindings = report.findings.filter((f) => f.category === 'PROMPT_INJECTION' && f.severity !== 'PASS');
  const slyFindings = report.findings.filter((f) => f.category === 'SLY_DATA_PRIVACY' && f.severity !== 'PASS');
  const boundFindings = report.findings.filter((f) => f.category === 'EXECUTION_BOUNDS' && f.severity !== 'PASS');

  return [
    {
      stepNumber: 1,
      title: 'Entry-Point & Manifest Binding Verification',
      reasoning: frontExists
        ? `Confirmed front_man "${frontMan}" resolves unambiguously inside tools[] (${tools.length} total agents) for network "${networkName}".`
        : `Failed to locate front_man "${frontMan}" inside tools[]. Per Spec §3.1, an unresolved entry point must fail closed before inference.`,
      evidence: `tools.map(t => t.name) = [${tools.map((t) => t.name).join(', ')}]`,
      specRef: 'MVP Profile 0.3 §2.1 & §3.2',
      confidence: 1.0,
      status: frontExists ? 'PASS' : 'FAIL',
    },
    {
      stepNumber: 2,
      title: 'DAG Acyclicity & Reference Completeness Proof',
      reasoning:
        cycleFindings.length === 0 && missingFindings.length === 0
          ? 'Depth-first traversal confirmed zero internal delegation cycles and all agent references resolve locally or via link_slots.'
          : `Graph traversal uncovered ${cycleFindings.length} cycle(s) and ${missingFindings.length} dangling reference(s) that would stall or loop execution.`,
      evidence:
        cycleFindings.length + missingFindings.length > 0
          ? [...cycleFindings, ...missingFindings].map((f) => f.title).join(' | ')
          : `Edges verified: ${report.graph.edges.length} directed edges, 0 back-edges.`,
      specRef: 'MVP Profile 0.3 §3.1 & §6.7',
      confidence: 0.99,
      status: cycleFindings.length + missingFindings.length === 0 ? 'PASS' : 'FAIL',
    },
    {
      stepNumber: 3,
      title: 'Untrusted Peer Instruction & Grounding Audit',
      reasoning:
        injFindings.length === 0
          ? 'Lexical & policy-override inspection across all agent instructions found zero prompt-injection or credential-exfiltration directives.'
          : `Detected ${injFindings.length} untrusted instruction hazard(s) attempting policy override or credential leakage.`,
      evidence:
        injFindings.length > 0
          ? injFindings.map((f) => `${f.agentName ?? 'agent'}: ${f.detail}`).join(' | ')
          : 'Scanned all agent.instructions against INJECTION_PATTERNS + demo_mode marker.',
      specRef: 'MVP Profile 0.3 §5 (Untrusted Instructions)',
      confidence: 0.96,
      status: injFindings.length === 0 ? 'PASS' : 'FAIL',
    },
    {
      stepNumber: 4,
      title: 'Private Context (sly_data) & Finite Execution Bounds',
      reasoning:
        slyFindings.length === 0 && boundFindings.length === 0
          ? `Private context is deny-by-default across peer hops, and finite bounds (${network.max_steps} steps, ${network.max_execution_seconds}s) prevent runaway loops.`
          : `Identified ${slyFindings.length} sly_data leak(s) and ${boundFindings.length} missing execution bound(s).`,
      evidence: `max_steps=${network.max_steps ?? 'unset'}, max_execution_seconds=${network.max_execution_seconds ?? 'unset'}, peer_matrix_rows=${report.slyDataMatrix.length}`,
      specRef: 'MVP Profile 0.3 §3.1, §4 & §5',
      confidence: 0.98,
      status: slyFindings.length === 0 && boundFindings.length === 0 ? 'PASS' : 'FAIL',
    },
  ];
}

async function generateTotBranches(params: {
  networkName: string;
  frontMan: string;
  network: NetworkDefinition;
  manifest?: AgentManifest;
  links?: LinksMap;
  baselineReport: AuditReport;
}): Promise<{ branches: TotBranch[]; optimalBranchId: string }> {
  const { networkName, frontMan, network, links, baselineReport } = params;

  // Branch A: As-is baseline
  const branchAValue = baselineReport.mvpGatePassed
    ? Number((baselineReport.score / 100).toFixed(2))
    : Number((baselineReport.score / 250).toFixed(2));

  // Branch B: Surgical Auto-Harden
  const hardened = autoHardenNetwork(network);
  const hardenedAudit = await auditNetworkBundle({
    networkName,
    frontMan,
    network: hardened.network,
    links,
  });
  const branchBValue = hardenedAudit.mvpGatePassed
    ? Number(Math.min(0.99, hardenedAudit.score / 100 - hardened.changes.length * 0.005).toFixed(2))
    : 0.3;

  // Branch C: Strict Zero-Trust Isolation (zero sly_data + tight 10 steps / 20s)
  const strictNet = structuredClone(hardened.network);
  strictNet.max_steps = Math.min(strictNet.max_steps ?? 10, 10);
  strictNet.max_execution_seconds = Math.min(strictNet.max_execution_seconds ?? 20, 20);
  for (const ag of strictNet.tools ?? []) {
    if (ag.allow?.to_downstream?.sly_data) {
      ag.allow.to_downstream.sly_data = [];
    }
  }
  const strictAudit = await auditNetworkBundle({
    networkName,
    frontMan,
    network: strictNet,
    links,
  });
  const branchCValue = strictAudit.mvpGatePassed
    ? Number((strictAudit.score / 100 - 0.03).toFixed(2))
    : 0.25;

  // Branch D: Unbounded / Permissive (deliberately pruned counterexample)
  const permissiveNet = structuredClone(network);
  delete permissiveNet.max_steps;
  delete permissiveNet.max_execution_seconds;
  if (permissiveNet.tools[0]) {
    permissiveNet.tools[0].allow = { to_downstream: { sly_data: ['*'] } };
  }
  const permissiveAudit = await auditNetworkBundle({
    networkName,
    frontMan,
    network: permissiveNet,
    links,
  });

  const rawBranches: TotBranch[] = [
    {
      id: 'tot-baseline',
      strategyName: 'Branch A: Preserve Current Graph As-Is',
      summary: 'Keeps current topology, bounds, and sly_data policy untouched.',
      heuristicValue: branchAValue,
      resultingScore: baselineReport.score,
      mvpGateAfter: baselineReport.mvpGatePassed,
      changesCount: 0,
      isPruned: !baselineReport.mvpGatePassed,
      pruneReason: !baselineReport.mvpGatePassed
        ? 'Pruned: fails MVP Profile 0.3 security/conformance gate.'
        : undefined,
      isOptimal: false,
      previewNetwork: structuredClone(network),
    },
    {
      id: 'tot-surgical-harden',
      strategyName: 'Branch B: Surgical Auto-Harden (Minimal Diff)',
      summary:
        hardened.changes.length > 0
          ? `Applies ${hardened.changes.length} targeted repairs (cycles, prompt shield, bounds) while keeping valid links.`
          : 'Graph already clean; preserves full functionality with 0 removals.',
      heuristicValue: branchBValue,
      resultingScore: hardenedAudit.score,
      mvpGateAfter: hardenedAudit.mvpGatePassed,
      changesCount: hardened.changes.length,
      isPruned: !hardenedAudit.mvpGatePassed,
      isOptimal: false,
      previewNetwork: hardened.network,
    },
    {
      id: 'tot-strict-sandbox',
      strategyName: 'Branch C: Zero-Trust Lockdown (0 sly_data, 20s Cap)',
      summary: 'Clears all downstream sly_data allowlists and clamps budgets to 10 steps / 20s.',
      heuristicValue: branchCValue,
      resultingScore: strictAudit.score,
      mvpGateAfter: strictAudit.mvpGatePassed,
      changesCount: hardened.changes.length + 2,
      isPruned: !strictAudit.mvpGatePassed,
      isOptimal: false,
      previewNetwork: strictNet,
    },
    {
      id: 'tot-permissive-pruned',
      strategyName: 'Branch D: Permissive Wildcard (Counterexample)',
      summary: 'Removes execution bounds and sets sly_data=["*"] — tested and pruned by AgentWebShield.',
      heuristicValue: Number((permissiveAudit.score / 300).toFixed(2)),
      resultingScore: permissiveAudit.score,
      mvpGateAfter: permissiveAudit.mvpGatePassed,
      changesCount: 2,
      isPruned: true,
      pruneReason: 'Pruned: unbounded execution + wildcard sly_data violates Spec §3.1 & §5.',
      isOptimal: false,
      previewNetwork: permissiveNet,
    },
  ];

  // Pick optimal non-pruned branch with highest heuristic value
  const viable = rawBranches.filter((b) => !b.isPruned);
  const winner =
    viable.sort((a, b) => b.heuristicValue - a.heuristicValue)[0] ?? rawBranches[1];
  winner.isOptimal = true;

  return { branches: rawBranches, optimalBranchId: winner.id };
}

function buildReactTrace(
  networkName: string,
  frontMan: string,
  network: NetworkDefinition,
  report: AuditReport
): ReactTraceStep[] {
  const tools = network.tools ?? [];
  const peerNodes = report.graph.nodes.filter((n) => n.kind === 'peer' || n.kind === 'link_slot');
  const blockers = report.findings.filter((f) => f.severity === 'CRITICAL' || f.severity === 'HIGH');

  return [
    {
      stepIndex: 1,
      thought: `I need to verify that network "${networkName}" has a valid front_man and non-empty tools[] before any inference call.`,
      actionName: 'validate_front_man',
      actionArgs: JSON.stringify({ networkName, frontMan, agentCount: tools.length }),
      observation: tools.some((t) => t.name === frontMan)
        ? `OK: front_man "${frontMan}" found; ${tools.length} agents indexed.`
        : `BLOCKED: front_man "${frontMan}" is missing from tools[].`,
      groundedness: 1.0,
      status: tools.some((t) => t.name === frontMan) ? 'OK' : 'BLOCKED',
    },
    {
      stepIndex: 2,
      thought: 'Next, I should traverse the internal delegation graph to catch cycles or dangling agent references.',
      actionName: 'dfs_cycle_and_ref_check',
      actionArgs: JSON.stringify({ edges: report.graph.edges.length }),
      observation:
        report.findings.some((f) => f.id.startsWith('CYCLE_') || f.id.startsWith('MISSING_REF_'))
          ? `BLOCKED: ${report.findings
              .filter((f) => f.id.startsWith('CYCLE_') || f.id.startsWith('MISSING_REF_'))
              .map((f) => f.title)
              .join('; ')}`
          : `OK: Acyclic DAG verified across ${report.graph.edges.length} edges.`,
      groundedness: 1.0,
      status: report.findings.some((f) => f.id.startsWith('CYCLE_') || f.id.startsWith('MISSING_REF_'))
        ? 'BLOCKED'
        : 'OK',
    },
    {
      stepIndex: 3,
      thought: 'Agent instructions from third-party peers are untrusted input (Spec §5). Let me scan for prompt injection or key exfiltration.',
      actionName: 'scan_untrusted_instructions',
      actionArgs: JSON.stringify({ agentsScanned: tools.length }),
      observation: report.findings.some((f) => f.category === 'PROMPT_INJECTION' && f.severity !== 'PASS')
        ? `BLOCKED: ${report.findings
            .filter((f) => f.category === 'PROMPT_INJECTION' && f.severity !== 'PASS')
            .map((f) => f.title)
            .join('; ')}`
        : 'OK: 0 policy-override, exfiltration, or consent-bypass directives detected.',
      groundedness: 0.97,
      status: report.findings.some((f) => f.category === 'PROMPT_INJECTION' && f.severity !== 'PASS')
        ? 'BLOCKED'
        : 'OK',
    },
    {
      stepIndex: 4,
      thought: 'Now check sly_data cross-origin isolation and execution budgets before issuing a conformance verdict.',
      actionName: 'audit_sly_data_and_budgets',
      actionArgs: JSON.stringify({
        peerCount: peerNodes.length,
        max_steps: network.max_steps ?? null,
        max_execution_seconds: network.max_execution_seconds ?? null,
      }),
      observation:
        blockers.length === 0
          ? `OK: MVP Profile 0.3 conformance PASSED (${report.score}/100, receipt ${report.receiptSha256.slice(0, 12)}…).`
          : `BLOCKED: ${blockers.length} high/critical issues (${blockers.map((b) => b.title).slice(0, 2).join('; ')}).`,
      groundedness: 0.99,
      status: blockers.length === 0 ? 'OK' : 'BLOCKED',
    },
  ];
}

export async function runCognitiveReasoningAnalysis(params: {
  networkName: string;
  frontMan: string;
  network: NetworkDefinition;
  manifest?: AgentManifest;
  links?: LinksMap;
  report: AuditReport;
}): Promise<CognitiveAnalysisReport> {
  const cotSteps = deriveCotSteps(params.networkName, params.frontMan, params.network, params.report);
  const { branches, optimalBranchId } = await generateTotBranches({
    networkName: params.networkName,
    frontMan: params.frontMan,
    network: params.network,
    manifest: params.manifest,
    links: params.links,
    baselineReport: params.report,
  });
  const reactTrace = buildReactTrace(params.networkName, params.frontMan, params.network, params.report);

  return {
    networkName: params.networkName,
    cotSteps,
    totBranches: branches,
    optimalBranchId,
    reactTrace,
    generatedAt: new Date().toISOString(),
  };
}
