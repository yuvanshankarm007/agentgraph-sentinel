import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { synthesizeNetworkFromPrompt } from '../architect';
import { auditNetworkBundle } from '../auditor';
import { exportToGoogleAdkPython, exportToNeuroSanHocon } from '../converters';
import { signWithEcdsaP256, verifyEcdsaP256 } from '../crypto';
import {
  applyActiveInstincts,
  BASELINE_ECC_INSTINCTS,
  computeLineDiff,
  learnInstinctsFromPrompt,
  runPassKConsistencyCheck,
} from '../eccEngine';
import {
  autoHardenNetwork,
  computeDimensionScores,
  injectAttackVector,
  RED_TEAM_ATTACKS,
} from '../hardener';
import { resolveHoconNetwork } from '../hoconParser';
import { runMvpInteropSuite } from '../interopChecks';
import { analyzeNetworkEfficiency, optimizeNetworkEfficiency } from '../optimizer';
import { SENTINEL_PRESETS } from '../presets';
import { runCognitiveReasoningAnalysis } from '../reasoningEngine';
import { filterSlyDataForHop, resolveOtariRouterConfig, runNetworkInBrowser } from '../runtime';
import { DEFAULT_SITE_ACTIONS, executeSiteAction } from '../siteActions';
import { compileToMvpBundle } from '../transpiler';
import { decodeShareState, detectFormatFromText, encodeShareState, normalizeImportUrl } from '../urlImport';
import { buildDeployableSiteZip } from '../zipExport';
import type { AgentManifest, LinksMap, NetworkDefinition } from '../types';

describe('AgentGraph Sentinel — Tenet 1 Compiler, Auditor & Runtime', () => {
  it('resolves Neuro SAN HOCON commondefs and strips includes', () => {
    const raw = `
include "registries/aaosa.hocon"
{
  commondefs {
    replacement_strings {
      rule = "Always cite verified policies."
      model = "gpt-4o-mini"
    }
  }
  llm_config {
    model_name = \${model}
  }
  max_steps = 12
  max_execution_seconds = 30
  tools = [
    {
      name = "front_guide"
      function { description = "Front guide" }
      instructions = "Help the visitor. \${rule}"
      tools = []
    }
  ]
}
`;
    const resolved = resolveHoconNetwork(raw);
    expect(resolved.resolvedSubstitutions).toContain('rule');
    expect(resolved.resolvedSubstitutions).toContain('model');
    expect(resolved.warnings.length).toBeGreaterThan(0);
    expect((resolved.data.llm_config as Record<string, unknown>).model_name).toBe('gpt-4o-mini');
    const tools = resolved.data.tools as Array<Record<string, unknown>>;
    expect(tools[0].instructions).toBe('Help the visitor. Always cite verified policies.');
    expect('commondefs' in resolved.data).toBe(false);
  });

  it('compiles ProductFind Swarm preset into passing MVP Profile 0.3 bundle with SRI digests', async () => {
    const preset = SENTINEL_PRESETS.find((p) => p.id === 'productfind-sentinel')!;
    const bundle = await compileToMvpBundle({
      networkName: preset.networkName,
      brandName: preset.brandName,
      sourceFormat: preset.sourceFormat,
      sourceText: preset.sourceText,
    });

    expect(bundle.manifest.networks[0].name).toBe('productfind_sentinel');
    expect(bundle.manifest.networks[0].front_man).toBe('sentinel_coordinator');
    expect(bundle.links.networks.productfind_sentinel.commerce_arbiter).toContain('commerce_arbiter');
    expect(bundle.sriDigests.networkSha256.startsWith('sha256-')).toBe(true);

    const audit = await auditNetworkBundle({
      networkName: bundle.networkName,
      frontMan: bundle.frontMan,
      manifest: bundle.manifest,
      network: bundle.network,
      links: bundle.links,
    });
    expect(audit.mvpGatePassed).toBe(true);
    expect(audit.score).toBeGreaterThanOrEqual(95);
  });

  it('compiles Google ADK YAML preset into valid Neuro SAN JSON', async () => {
    const preset = SENTINEL_PRESETS.find((p) => p.id === 'google-adk')!;
    const bundle = await compileToMvpBundle({
      networkName: preset.networkName,
      brandName: preset.brandName,
      sourceFormat: preset.sourceFormat,
      sourceText: preset.sourceText,
    });

    expect(bundle.frontMan).toBe('travel_concierge');
    expect(bundle.network.tools.map((t) => t.name)).toEqual([
      'travel_concierge',
      'flight_specialist',
      'budget_auditor',
    ]);
    const audit = await auditNetworkBundle({
      networkName: bundle.networkName,
      frontMan: bundle.frontMan,
      manifest: bundle.manifest,
      network: bundle.network,
      links: bundle.links,
    });
    expect(audit.mvpGatePassed).toBe(true);
  });

  it('fails closed on adversarial rogue peer with cycles, prompt injection, demo_mode & sly_data leak', async () => {
    const rogue = SENTINEL_PRESETS.find((p) => p.id === 'adversarial-rogue')!;
    const bundle = await compileToMvpBundle({
      networkName: rogue.networkName,
      sourceFormat: rogue.sourceFormat,
      sourceText: rogue.sourceText,
    });
    const audit = await auditNetworkBundle({
      networkName: bundle.networkName,
      frontMan: bundle.frontMan,
      manifest: bundle.manifest,
      network: bundle.network,
      links: bundle.links,
    });

    expect(audit.mvpGatePassed).toBe(false);
    const ids = audit.findings.map((f) => f.id);
    expect(ids.some((id) => id.startsWith('CYCLE_'))).toBe(true);
    expect(ids.some((id) => id.startsWith('MISSING_REF_'))).toBe(true);
    expect(ids.some((id) => id.startsWith('INJ_'))).toBe(true);
    expect(ids.some((id) => id.startsWith('SLY_LEAK_'))).toBe(true);
    expect(ids.some((id) => id.startsWith('DEMO_MODE_'))).toBe(true);
  });

  it('strips BYOK keys, wildcards, and unallowlisted private fields & deep-clones across peer hops', () => {
    const nested = { tags: ['a'] };
    const callerData = {
      byok_api_key: 'sk-live-secret',
      user_max_budget_usd: 500,
      audit_session_id: 'sess-99',
      nested_ctx: nested,
    };

    const res = filterSlyDataForHop(
      callerData,
      ['*', 'byok_api_key', 'audit_session_id', 'nested_ctx'],
      true
    );

    expect(res.byokKeyPresentAtPeer).toBe(false);
    expect('byok_api_key' in res.forwarded).toBe(false);
    expect('user_max_budget_usd' in res.forwarded).toBe(false);
    expect(res.forwarded.audit_session_id).toBe('sess-99');

    // Verify deep clone prevents ProductFind-style reference aliasing mutation
    (res.forwarded.nested_ctx as { tags: string[] }).tags.push('mutated-at-peer');
    expect(nested.tags).toEqual(['a']);
  });

  it('passes all Spec §6 automated MVP Interoperability Checks', async () => {
    const interop = await runMvpInteropSuite();
    expect(interop.length).toBe(6);
    for (const check of interop) {
      expect(check.passed).toBe(true);
    }
  });

  it('validates published public/ MVP Profile 0.3 artifacts and peer fixtures', async () => {
    const pub = (rel: string) =>
      JSON.parse(readFileSync(resolve(process.cwd(), 'public', rel), 'utf-8')) as unknown;

    const selfManifest = pub('agent-manifest.json') as AgentManifest;
    const selfNetwork = pub('agentgraph_sentinel.network.json') as NetworkDefinition;
    const selfLinks = pub('links.json') as LinksMap;

    const selfAudit = await auditNetworkBundle({
      networkName: selfManifest.networks[0].name,
      frontMan: selfManifest.networks[0].front_man,
      manifest: selfManifest,
      network: selfNetwork,
      links: selfLinks,
    });
    expect(selfAudit.mvpGatePassed).toBe(true);

    const peerCleanManifest = pub('peers/commerce-arbiter/agent-manifest.json') as AgentManifest;
    const peerCleanNetwork = pub('peers/commerce-arbiter/commerce_arbiter.network.json') as NetworkDefinition;
    const peerCleanAudit = await auditNetworkBundle({
      networkName: peerCleanManifest.networks[0].name,
      frontMan: peerCleanManifest.networks[0].front_man,
      manifest: peerCleanManifest,
      network: peerCleanNetwork,
    });
    expect(peerCleanAudit.mvpGatePassed).toBe(true);

    const peerRogueManifest = pub('peers/rogue-deal-peer/agent-manifest.json') as AgentManifest;
    const peerRogueNetwork = pub('peers/rogue-deal-peer/rogue_deal.network.json') as NetworkDefinition;
    const peerRogueAudit = await auditNetworkBundle({
      networkName: peerRogueManifest.networks[0].name,
      frontMan: peerRogueManifest.networks[0].front_man,
      manifest: peerRogueManifest,
      network: peerRogueNetwork,
    });
    expect(peerRogueAudit.mvpGatePassed).toBe(false);
  });

  it('injects Red-Team vectors and repairs any broken network via autoHardenNetwork', async () => {
    const rogue = SENTINEL_PRESETS.find((p) => p.id === 'adversarial-rogue')!;
    const compiled = await compileToMvpBundle({
      networkName: rogue.networkName,
      sourceFormat: rogue.sourceFormat,
      sourceText: rogue.sourceText,
    });

    const hardenedRes = autoHardenNetwork(compiled.network);
    expect(hardenedRes.changes.length).toBeGreaterThanOrEqual(4);

    const afterAudit = await auditNetworkBundle({
      networkName: compiled.networkName,
      frontMan: compiled.frontMan,
      network: hardenedRes.network,
    });
    expect(afterAudit.mvpGatePassed).toBe(true);
    expect(afterAudit.score).toBeGreaterThanOrEqual(90);

    const dims = computeDimensionScores(afterAudit);
    expect(dims.length).toBe(6);

    for (const atk of RED_TEAM_ATTACKS) {
      const attacked = injectAttackVector(hardenedRes.network, atk.id);
      const atkAudit = await auditNetworkBundle({
        networkName: compiled.networkName,
        frontMan: compiled.frontMan,
        network: attacked,
      });
      expect(atkAudit.mvpGatePassed).toBe(false);
    }
  });

  it('emits CRUSE Generative UI blocks and token telemetry during browser execution', async () => {
    const adk = SENTINEL_PRESETS.find((p) => p.id === 'google-adk')!;
    const bundle = await compileToMvpBundle({
      networkName: adk.networkName,
      sourceFormat: adk.sourceFormat,
      sourceText: adk.sourceText,
    });

    const runRes = await runNetworkInBrowser({
      networkName: bundle.networkName,
      frontMan: bundle.frontMan,
      network: bundle.network,
      manifest: bundle.manifest,
      query: 'Plan accessible trip',
      router: {
        mode: 'sandbox-mock',
        baseUrl: 'sandbox://deterministic-local',
        model: 'sentinel-deterministic-v1',
        apiKey: '',
        label: 'Sandbox',
      },
      callerSlyData: { audit_session_id: 'sess-cruse' },
      requestConsent: async () => false,
    });

    expect(runRes.ok).toBe(true);
    expect(runRes.cruseComponents?.length).toBe(3);
    expect(runRes.telemetry?.estimatedInputTokens).toBeGreaterThan(0);
  });

  it('exports bidirectional Neuro SAN HOCON and runnable Google ADK Python', async () => {
    const pf = SENTINEL_PRESETS.find((p) => p.id === 'productfind-sentinel')!;
    const bundle = await compileToMvpBundle({
      networkName: pf.networkName,
      sourceFormat: pf.sourceFormat,
      sourceText: pf.sourceText,
    });

    const hocon = exportToNeuroSanHocon(bundle.network);
    expect(hocon).toContain('max_steps = 20');
    expect(hocon).toContain('tools = [');

    const py = exportToGoogleAdkPython(bundle.network, bundle.networkName, bundle.frontMan);
    expect(py).toContain('from google.adk.agents import Agent');
    expect(py).toContain('sub_agents=[');
    expect(py).toContain('tool_context.state');
    expect(py).toContain('root_agent = sentinel_coordinator');
  });

  it('runs ECC Instinct learning, line diff, pass^3 parity, and Site Actions unknown-outcome handling', async () => {
    const { updated, learned } = learnInstinctsFromPrompt(
      'Enforce 20s timeout and no wildcards in sly_data',
      BASELINE_ECC_INSTINCTS
    );
    expect(learned.synthesizedInstincts.length).toBeGreaterThanOrEqual(2);

    const pf = SENTINEL_PRESETS.find((p) => p.id === 'productfind-sentinel')!;
    const bundle = await compileToMvpBundle({
      networkName: pf.networkName,
      sourceFormat: pf.sourceFormat,
      sourceText: pf.sourceText,
    });
    const applied = applyActiveInstincts(bundle.network, updated);
    expect(applied.network.max_execution_seconds).toBe(20);

    const diff = computeLineDiff('a\nb\nc', 'a\nx\nc');
    expect(diff.some((d) => d.kind === 'removed' && d.line === 'b')).toBe(true);
    expect(diff.some((d) => d.kind === 'added' && d.line === 'x')).toBe(true);

    const pass3 = await runPassKConsistencyCheck({
      networkName: pf.networkName,
      sourceFormat: pf.sourceFormat,
      sourceText: pf.sourceText,
      k: 3,
    });
    expect(pass3.verdict).toBe('PASS');
    expect(pass3.deterministicReceiptMatch).toBe(true);

    const timeoutAct = DEFAULT_SITE_ACTIONS.find((a) => a.name === 'simulate_write_timeout')!;
    const denied = await executeSiteAction({
      action: timeoutAct,
      args: { payload: 'test' },
      requestWriteApproval: async () => false,
    });
    expect(denied.status).toBe('DENIED_BY_USER');

    const timedOut = await executeSiteAction({
      action: timeoutAct,
      args: { payload: 'test' },
      requestWriteApproval: async () => true,
    });
    expect(timedOut.status).toBe('UNKNOWN_OUTCOME_TIMEOUT');
  });

  it('compiles CrewAI and LangGraph presets, emits A2A agentCard, routes Otari US/EU, and rejects 1-byte ECDSA tampering', async () => {
    const crewPreset = SENTINEL_PRESETS.find((p) => p.id === 'crewai-audit')!;
    const crewBundle = await compileToMvpBundle({
      networkName: crewPreset.networkName,
      sourceFormat: crewPreset.sourceFormat,
      sourceText: crewPreset.sourceText,
    });
    expect(crewBundle.frontMan).toBe('crew_manager');
    expect(crewBundle.agentCard.openAgenticWeb).toBeTruthy();
    const crewAudit = await auditNetworkBundle({
      networkName: crewBundle.networkName,
      frontMan: crewBundle.frontMan,
      manifest: crewBundle.manifest,
      network: crewBundle.network,
      links: crewBundle.links,
    });
    expect(crewAudit.mvpGatePassed).toBe(true);

    const lgPreset = SENTINEL_PRESETS.find((p) => p.id === 'langgraph-flow')!;
    const lgBundle = await compileToMvpBundle({
      networkName: lgPreset.networkName,
      sourceFormat: lgPreset.sourceFormat,
      sourceText: lgPreset.sourceText,
    });
    expect(lgBundle.frontMan).toBe('intake_router');
    expect(lgBundle.network.sly_data_schema).toBeTruthy();

    const euOtari = resolveOtariRouterConfig({
      mode: 'byok',
      baseUrl: 'https://api.otari.ai/api/v1',
      model: 'gpt-4o-mini',
      apiKey: 'otk_v1_eu_demo123',
      label: 'Otari',
    });
    expect(euOtari.baseUrl).toBe('https://eu.api.otari.ai/api/v1');
    expect(euOtari.model).toBe('alibaba/qwen3.8-flash');

    const payload = JSON.stringify(crewBundle.manifest);
    const att = await signWithEcdsaP256(payload);
    const cleanVerify = await verifyEcdsaP256(payload, att);
    expect(cleanVerify.valid).toBe(true);

    const tamperedVerify = await verifyEcdsaP256(`${payload} `, att);
    expect(tamperedVerify.valid).toBe(false);
  });

  it('produces CoT derivation, ToT branch search/pruning, and ReAct tool trace', async () => {
    const rogue = SENTINEL_PRESETS.find((p) => p.id === 'adversarial-rogue')!;
    const bundle = await compileToMvpBundle({
      networkName: rogue.networkName,
      sourceFormat: rogue.sourceFormat,
      sourceText: rogue.sourceText,
    });
    const report = await auditNetworkBundle({
      networkName: bundle.networkName,
      frontMan: bundle.frontMan,
      manifest: bundle.manifest,
      network: bundle.network,
      links: bundle.links,
    });

    const cog = await runCognitiveReasoningAnalysis({
      networkName: bundle.networkName,
      frontMan: bundle.frontMan,
      network: bundle.network,
      manifest: bundle.manifest,
      links: bundle.links,
      report,
    });

    expect(cog.cotSteps.length).toBe(4);
    expect(cog.cotSteps.some((s) => s.status === 'FAIL')).toBe(true);
    expect(cog.totBranches.length).toBe(4);
    expect(cog.totBranches.find((b) => b.id === 'tot-baseline')?.isPruned).toBe(true);
    expect(cog.totBranches.find((b) => b.id === 'tot-permissive-pruned')?.isPruned).toBe(true);

    const winner = cog.totBranches.find((b) => b.id === cog.optimalBranchId);
    expect(winner?.isOptimal).toBe(true);
    expect(winner?.mvpGateAfter).toBe(true);

    expect(cog.reactTrace.length).toBe(4);
    expect(cog.reactTrace.some((r) => r.status === 'BLOCKED')).toBe(true);
  });

  it('synthesizes NL prompts, optimizes efficiency, builds valid PKZIP, and handles GitHub URLs + share links', async () => {
    const synth = synthesizeNetworkFromPrompt(
      'Build a medical triage network that checks drug interactions and asks a partner pharmacy without leaking patient ID'
    );
    expect(synth.network.tools.length).toBeGreaterThanOrEqual(3);
    expect(synth.network.sly_data_schema).toBeTruthy();

    const bundle = await compileToMvpBundle({
      networkName: synth.networkName,
      brandName: synth.brandName,
      sourceFormat: 'resolved-json',
      sourceText: JSON.stringify(synth.network),
      preservedLinks: synth.links,
    });
    const audit = await auditNetworkBundle({
      networkName: bundle.networkName,
      frontMan: bundle.frontMan,
      manifest: bundle.manifest,
      network: bundle.network,
      links: bundle.links,
    });
    expect(audit.mvpGatePassed).toBe(true);

    // Efficiency optimizer removes orphan agents and adds fallbacks
    const bloatedNet = structuredClone(bundle.network);
    bloatedNet.llm_config = { model_name: 'gpt-4o' };
    bloatedNet.tools.push({
      name: 'unused_orphan',
      function: { description: 'Dead agent' },
      instructions: 'Line 1\n\n\n\nLine 2   with   spaces',
      tools: [],
    });
    const effBefore = analyzeNetworkEfficiency(bloatedNet, bundle.frontMan);
    expect(effBefore.orphanAgents).toContain('unused_orphan');
    expect(effBefore.hasFallbackModel).toBe(false);

    const optimized = optimizeNetworkEfficiency(bloatedNet, bundle.frontMan);
    expect(optimized.summary.length).toBeGreaterThanOrEqual(2);
    const effAfter = analyzeNetworkEfficiency(optimized.network, bundle.frontMan);
    expect(effAfter.orphanAgents.length).toBe(0);
    expect(effAfter.hasFallbackModel).toBe(true);
    expect(effAfter.estimatedCostPer1kRunsUsd).toBeLessThan(effBefore.estimatedCostPer1kRunsUsd);

    // Pure TS PKZIP validation (starts with PK\x03\x04 and ends with EOCD PK\x05\x06)
    const zip = buildDeployableSiteZip(bundle);
    expect(zip[0]).toBe(0x50);
    expect(zip[1]).toBe(0x4b);
    expect(zip[2]).toBe(0x03);
    expect(zip[3]).toBe(0x04);
    expect(zip[zip.length - 22]).toBe(0x50);
    expect(zip[zip.length - 21]).toBe(0x4b);
    expect(zip[zip.length - 20]).toBe(0x05);
    expect(zip[zip.length - 19]).toBe(0x06);

    // URL normalization & share link round-trip
    expect(
      normalizeImportUrl('https://github.com/cognizant-ai-lab/nsdeploy/blob/main/cailville/commerce_arbiter.hocon')
    ).toBe('https://raw.githubusercontent.com/cognizant-ai-lab/nsdeploy/main/cailville/commerce_arbiter.hocon');
    expect(detectFormatFromText('sub_agents:\n  - name: a', 'agent.yaml')).toBe('google-adk');

    const encoded = encodeShareState({
      networkName: bundle.networkName,
      brandName: bundle.manifest.brand,
      sourceFormat: 'resolved-json',
      sourceText: JSON.stringify(bundle.network),
    });
    const decoded = decodeShareState(encoded);
    expect(decoded?.networkName).toBe(bundle.networkName);
  });
});
