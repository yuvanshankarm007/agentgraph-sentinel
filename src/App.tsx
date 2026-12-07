import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Code2,
  Copy,
  Download,
  Globe,
  KeyRound,
  Link2,
  Lock,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Wand2,
  Workflow,
  Zap,
} from 'lucide-react';
import { CognitiveReasoningHub } from './components/CognitiveReasoningHub';
import { CruseRenderer, ScoreGauge } from './components/CruseRenderer';
import { EccLabPanel } from './components/EccLabPanel';
import { TopologyGraph } from './components/TopologyGraph';
import { VisualGraphBuilder } from './components/VisualGraphBuilder';
import { synthesizeNetworkFromPrompt } from './sentinel/architect';
import { auditNetworkBundle } from './sentinel/auditor';
import { exportToGoogleAdkPython, exportToNeuroSanHocon } from './sentinel/converters';
import {
  applyActiveInstincts,
  createGraphSnapshot,
  learnInstinctsFromPrompt,
  loadInstincts,
  resetInstincts,
  runPassKConsistencyCheck,
  saveInstincts,
  type EccInstinct,
  type GraphSnapshot,
  type PassKRunResult,
} from './sentinel/eccEngine';
import {
  autoHardenNetwork,
  generateStaticSiteHtml,
  injectAttackVector,
  RED_TEAM_ATTACKS,
  type HardenChange,
} from './sentinel/hardener';
import { runMvpInteropSuite, type InteropCheckResult } from './sentinel/interopChecks';
import { analyzeNetworkEfficiency, optimizeNetworkEfficiency } from './sentinel/optimizer';
import { SENTINEL_PRESETS } from './sentinel/presets';
import {
  runCognitiveReasoningAnalysis,
  type CognitiveAnalysisReport,
} from './sentinel/reasoningEngine';
import {
  clearStoredRouterConfig,
  DEFAULT_ROUTER_CONFIG,
  fetchAndVerifyPeerNetwork,
  loadStoredRouterConfig,
  OTARI_BROKEN_MODELS,
  OTARI_PRESET_ROUTER,
  resolveOtariRouterConfig,
  runNetworkInBrowser,
  saveRouterConfig,
  type PeerResolutionResult,
  type RunNetworkResult,
} from './sentinel/runtime';
import { DEFAULT_SITE_ACTIONS, executeSiteAction } from './sentinel/siteActions';
import { compileToMvpBundle } from './sentinel/transpiler';
import { decodeShareState, encodeShareState, importNetworkFromUrl } from './sentinel/urlImport';
import { buildDeployableSiteZip } from './sentinel/zipExport';
import type {
  AuditReport,
  CompiledBundle,
  ConsentRequest,
  ExecutionTraceEvent,
  NetworkDefinition,
  RouterConfig,
  SiteActionReceipt,
  SiteActionSpec,
  SourceFormat,
} from './sentinel/types';

type ActiveTab = 'build' | 'verify' | 'run';
type OutputArtifactTab = 'network' | 'manifest' | 'adk_py' | 'hocon' | 'links' | 'agent_card' | 'cors' | 'html';
type AuthorMode = 'visual' | 'code';

function downloadTextFile(filename: string, content: string, mime = 'application/json;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function downloadBinaryFile(filename: string, bytes: Uint8Array, mime = 'application/zip'): void {
  const buf = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buf).set(bytes);
  const blob = new Blob([buf], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function getInitialEditorState() {
  if (typeof window !== 'undefined' && window.location.hash.startsWith('#net=')) {
    const decoded = decodeShareState(window.location.hash.slice(5));
    if (decoded) {
      return {
        presetId: SENTINEL_PRESETS[0].id,
        ...decoded,
      };
    }
  }
  const p = SENTINEL_PRESETS[0];
  return {
    presetId: p.id,
    networkName: p.networkName,
    brandName: p.brandName,
    sourceFormat: p.sourceFormat,
    sourceText: p.sourceText,
  };
}

export function App() {
  const initial = useMemo(() => getInitialEditorState(), []);

  const [activeTab, setActiveTab] = useState<ActiveTab>('build');
  const [authorMode, setAuthorMode] = useState<AuthorMode>('visual');
  const [selectedPresetId, setSelectedPresetId] = useState<string>(initial.presetId);
  const [networkName, setNetworkName] = useState<string>(initial.networkName);
  const [brandName, setBrandName] = useState<string>(initial.brandName);
  const [sourceFormat, setSourceFormat] = useState<SourceFormat>(initial.sourceFormat);
  const [sourceText, setSourceText] = useState<string>(initial.sourceText);

  // NL Architect & URL Import
  const [nlPrompt, setNlPrompt] = useState<string>('');
  const [showUrlImport, setShowUrlImport] = useState<boolean>(false);
  const [importUrl, setImportUrl] = useState<string>('./agent-manifest.json');
  const [isImportingUrl, setIsImportingUrl] = useState<boolean>(false);

  const [compiled, setCompiled] = useState<CompiledBundle | null>(null);
  const [compileError, setCompileError] = useState<string | null>(null);
  const [auditReport, setAuditReport] = useState<AuditReport | null>(null);
  const [cognitiveReport, setCognitiveReport] = useState<CognitiveAnalysisReport | null>(null);
  const [outputTab, setOutputTab] = useState<OutputArtifactTab>('network');
  const [hardenLog, setHardenLog] = useState<HardenChange[]>([]);
  const [preservedLinks, setPreservedLinks] = useState<Record<string, string>>({});

  // Advanced / ECC state
  const [snapshots, setSnapshots] = useState<GraphSnapshot[]>([]);
  const pendingSnapLabelRef = useRef<string>('Initial Preset');
  const [instincts, setInstincts] = useState<EccInstinct[]>(() => loadInstincts());
  const [interopResults, setInteropResults] = useState<InteropCheckResult[]>([]);
  const [isRunningInterop, setIsRunningInterop] = useState<boolean>(false);
  const [passKResult, setPassKResult] = useState<PassKRunResult | null>(null);
  const [isRunningPassK, setIsRunningPassK] = useState<boolean>(false);

  // Test Run state
  const [routerConfig, setRouterConfig] = useState<RouterConfig>(() => loadStoredRouterConfig());
  const [queryText, setQueryText] = useState<string>(
    'Compare noise-canceling headphones with verified warranty and check commerce_arbiter terms.'
  );
  const [privateBudget, setPrivateBudget] = useState<string>('450');
  const [privateSessionId, setPrivateSessionId] = useState<string>('sess-sentinel-2026');
  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [traces, setTraces] = useState<ExecutionTraceEvent[]>([]);
  const [runtimeResult, setRuntimeResult] = useState<RunNetworkResult | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const [pendingConsent, setPendingConsent] = useState<ConsentRequest | null>(null);
  const consentResolveRef = useRef<((approved: boolean) => void) | null>(null);

  const [peerProbeUrl, setPeerProbeUrl] = useState<string>('./peers/commerce-arbiter/commerce_arbiter');
  const [peerProbeResult, setPeerProbeResult] = useState<PeerResolutionResult | null>(null);
  const [peerProbeError, setPeerProbeError] = useState<string | null>(null);
  const [isProbingPeer, setIsProbingPeer] = useState<boolean>(false);
  const [actionReceipt, setActionReceipt] = useState<SiteActionReceipt | null>(null);

  const [toast, setToast] = useState<string | null>(null);
  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 2500);
  };

  useEffect(() => {
    let cancelled = false;
    const runCompileAndAudit = async () => {
      try {
        const bundle = await compileToMvpBundle({
          networkName,
          brandName,
          sourceFormat,
          sourceText,
          preservedLinks,
        });
        const report = await auditNetworkBundle({
          networkName: bundle.networkName,
          frontMan: bundle.frontMan,
          manifest: bundle.manifest,
          network: bundle.network,
          links: bundle.links,
        });
        const cognitive = await runCognitiveReasoningAnalysis({
          networkName: bundle.networkName,
          frontMan: bundle.frontMan,
          network: bundle.network,
          manifest: bundle.manifest,
          links: bundle.links,
          report,
        });
        const snap = await createGraphSnapshot({
          label: pendingSnapLabelRef.current,
          networkName: bundle.networkName,
          sourceFormat,
          sourceText,
          audit: report,
        });
        pendingSnapLabelRef.current = 'Edited';

        if (!cancelled) {
          setCompiled(bundle);
          setAuditReport(report);
          setCognitiveReport(cognitive);
          setCompileError(null);
          setSnapshots((prev) => {
            if (prev[0]?.sha256 === snap.sha256) return prev;
            return [snap, ...prev].slice(0, 14);
          });
        }
      } catch (err) {
        if (!cancelled) {
          setCompileError(err instanceof Error ? err.message : String(err));
        }
      }
    };
    void runCompileAndAudit();
    return () => {
      cancelled = true;
    };
  }, [networkName, brandName, sourceFormat, sourceText, preservedLinks]);

  const handleSelectPreset = (presetId: string) => {
    const preset = SENTINEL_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    pendingSnapLabelRef.current = `Template: ${preset.label}`;
    setSelectedPresetId(preset.id);
    setNetworkName(preset.networkName);
    setBrandName(preset.brandName);
    setSourceFormat(preset.sourceFormat);
    setSourceText(preset.sourceText);
    setPreservedLinks({});
    setHardenLog([]);
    setTraces([]);
    setRuntimeResult(null);
    showToast(`Loaded "${preset.label}"`);
  };

  const handleApplyVisualNetwork = (nextNet: NetworkDefinition, reason: string) => {
    pendingSnapLabelRef.current = reason;
    if (compiled) {
      setPreservedLinks(compiled.links.networks[compiled.networkName] ?? {});
    }
    setSourceFormat('resolved-json');
    setSourceText(JSON.stringify(nextNet, null, 2));
    setHardenLog([]);
    showToast(reason);
  };

  const handleAutoFix = () => {
    if (!compiled) return;
    pendingSnapLabelRef.current = 'Auto-Fixed';
    setPreservedLinks(compiled.links.networks[compiled.networkName] ?? {});
    const { network: repaired, changes } = autoHardenNetwork(compiled.network);
    setSourceFormat('resolved-json');
    setSourceText(JSON.stringify(repaired, null, 2));
    setHardenLog(changes);
    showToast(
      changes.length > 0
        ? `Fixed ${changes.length} issue${changes.length === 1 ? '' : 's'} automatically`
        : 'Already passing — no fixes needed'
    );
  };

  const handleInjectAttack = (attackId: string, attackName: string) => {
    if (!compiled) return;
    pendingSnapLabelRef.current = `Test Attack: ${attackName}`;
    setPreservedLinks(compiled.links.networks[compiled.networkName] ?? {});
    const attacked = injectAttackVector(compiled.network, attackId);
    setSourceFormat('resolved-json');
    setSourceText(JSON.stringify(attacked, null, 2));
    setHardenLog([]);
    showToast(`Simulated "${attackName}"`);
  };

  const handleRollbackSnapshot = (snap: GraphSnapshot) => {
    pendingSnapLabelRef.current = `Restored ${snap.snapshotId}`;
    setNetworkName(snap.networkName);
    setSourceFormat(snap.sourceFormat);
    setSourceText(snap.sourceText);
    setHardenLog([]);
    showToast(`Restored checkpoint ${snap.snapshotId}`);
  };

  const handleLearnFromPrompt = (promptText: string) => {
    if (!promptText.trim()) return;
    const { updated, learned } = learnInstinctsFromPrompt(promptText, instincts);
    setInstincts(updated);
    showToast(learned.appliedRules[0] || 'Saved rule');
  };

  const handleToggleInstinct = (ruleId: string) => {
    const next = instincts.map((i) => (i.ruleId === ruleId ? { ...i, enabled: !i.enabled } : i));
    setInstincts(next);
    saveInstincts(next);
  };

  const handleApplyInstincts = () => {
    if (!compiled) return;
    const { network: updatedNet, notes } = applyActiveInstincts(compiled.network, instincts);
    if (notes.length === 0) {
      showToast('Network already matches all enabled rules');
      return;
    }
    pendingSnapLabelRef.current = 'Applied Policy Rules';
    setPreservedLinks(compiled.links.networks[compiled.networkName] ?? {});
    setSourceFormat('resolved-json');
    setSourceText(JSON.stringify(updatedNet, null, 2));
    showToast(`Applied ${notes.length} rules`);
  };

  const activeArtifactContent = useMemo(() => {
    if (!compiled) return '';
    if (outputTab === 'network') return JSON.stringify(compiled.network, null, 2);
    if (outputTab === 'manifest') return JSON.stringify(compiled.manifest, null, 2);
    if (outputTab === 'adk_py') {
      return exportToGoogleAdkPython(compiled.network, compiled.networkName, compiled.frontMan);
    }
    if (outputTab === 'hocon') return exportToNeuroSanHocon(compiled.network);
    if (outputTab === 'links') return JSON.stringify(compiled.links, null, 2);
    if (outputTab === 'agent_card') return JSON.stringify(compiled.agentCard, null, 2);
    if (outputTab === 'cors') return compiled.corsHeadersJson;
    return generateStaticSiteHtml(compiled);
  }, [compiled, outputTab]);

  const activeArtifactFilename = useMemo(() => {
    const slug = compiled?.networkName || 'agent_network';
    if (outputTab === 'network') return `${slug}.network.json`;
    if (outputTab === 'manifest') return 'agent-manifest.json';
    if (outputTab === 'adk_py') return `${slug}_adk_agent.py`;
    if (outputTab === 'hocon') return `${slug}.hocon`;
    if (outputTab === 'links') return 'links.json';
    if (outputTab === 'agent_card') return 'agent-card.json';
    if (outputTab === 'cors') return 'vercel.json';
    return 'index.html';
  }, [compiled, outputTab]);

  const handleDownloadZip = () => {
    if (!compiled) return;
    const zipBytes = buildDeployableSiteZip(compiled);
    downloadBinaryFile(`${compiled.networkName}-agentic-site.zip`, zipBytes);
    showToast(`Downloaded ${compiled.networkName}-agentic-site.zip (9 deployable files)`);
  };

  const handleShareLink = () => {
    const token = encodeShareState({ networkName, brandName, sourceFormat, sourceText });
    const shareUrl = `${window.location.origin}${window.location.pathname}#net=${token}`;
    window.history.replaceState(null, '', `#net=${token}`);
    void navigator.clipboard?.writeText(shareUrl);
    showToast('Copied shareable network URL to clipboard');
  };

  const handleGenerateFromPrompt = () => {
    try {
      const generated = synthesizeNetworkFromPrompt(nlPrompt);
      pendingSnapLabelRef.current = 'Generated from Prompt';
      setNetworkName(generated.networkName);
      setBrandName(generated.brandName);
      setPreservedLinks(generated.links);
      setSourceFormat('resolved-json');
      setSourceText(JSON.stringify(generated.network, null, 2));
      setHardenLog([]);
      setRuntimeResult(null);
      setTraces([]);
      showToast(`Generated "${generated.networkName}" (${generated.network.tools.length} agents)`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Enter a prompt to generate');
    }
  };

  const handleImportFromUrl = async () => {
    if (!importUrl.trim()) return;
    setIsImportingUrl(true);
    try {
      const imported = await importNetworkFromUrl(importUrl);
      pendingSnapLabelRef.current = 'Imported from URL';
      setNetworkName(imported.networkName);
      setBrandName(imported.brandName);
      setPreservedLinks({});
      setSourceFormat(imported.sourceFormat);
      setSourceText(imported.sourceText);
      setShowUrlImport(false);
      showToast(`Imported ${imported.networkName} (${imported.sourceFormat})`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to import URL');
    } finally {
      setIsImportingUrl(false);
    }
  };

  const efficiencyReport = useMemo(
    () => (compiled ? analyzeNetworkEfficiency(compiled.network, compiled.frontMan) : null),
    [compiled]
  );

  const handleOptimizeEfficiency = () => {
    if (!compiled) return;
    const { network: optimized, summary } = optimizeNetworkEfficiency(
      compiled.network,
      compiled.frontMan
    );
    if (summary.length === 0) {
      showToast('Already at A+ efficiency');
      return;
    }
    pendingSnapLabelRef.current = 'Optimized Efficiency';
    setPreservedLinks(compiled.links.networks[compiled.networkName] ?? {});
    setSourceFormat('resolved-json');
    setSourceText(JSON.stringify(optimized, null, 2));
    showToast(summary.join(' · '));
  };

  const handleSaveRouter = (next: RouterConfig) => {
    const normalized = resolveOtariRouterConfig(next);
    setRouterConfig(normalized);
    saveRouterConfig(normalized);
  };

  const handleClearRouter = () => {
    clearStoredRouterConfig();
    setRouterConfig(DEFAULT_ROUTER_CONFIG);
    showToast('Switched to Zero-Key Demo Mode');
  };

  const handleRunInBrowser = async () => {
    if (!compiled) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setIsRunning(true);
    setTraces([]);
    setRuntimeResult(null);

    const callerSlyData: Record<string, unknown> = {
      audit_session_id: privateSessionId,
      user_max_budget_usd: Number(privateBudget) || 450,
    };
    if (routerConfig.apiKey.trim()) {
      callerSlyData.byok_api_key = routerConfig.apiKey.trim();
    }

    const res = await runNetworkInBrowser({
      networkName: compiled.networkName,
      frontMan: compiled.frontMan,
      network: compiled.network,
      manifest: compiled.manifest,
      links: compiled.links.networks[compiled.networkName],
      query: queryText,
      router: routerConfig,
      callerSlyData,
      signal: controller.signal,
      onTrace: (evt) => setTraces((prev) => [...prev, evt]),
      requestConsent: (req) =>
        new Promise<boolean>((resolve) => {
          setPendingConsent(req);
          consentResolveRef.current = resolve;
        }),
    });

    setRuntimeResult(res);
    setIsRunning(false);
  };

  const handleConsentDecision = (approved: boolean) => {
    const resolver = consentResolveRef.current;
    consentResolveRef.current = null;
    setPendingConsent(null);
    resolver?.(approved);
  };

  const handleProbePeer = async (targetUrl = peerProbeUrl) => {
    setPeerProbeUrl(targetUrl);
    setIsProbingPeer(true);
    setPeerProbeError(null);
    setPeerProbeResult(null);
    try {
      const res = await fetchAndVerifyPeerNetwork(targetUrl);
      setPeerProbeResult(res);
    } catch (err) {
      setPeerProbeError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsProbingPeer(false);
    }
  };

  const handleExecuteSiteAction = async (action: SiteActionSpec) => {
    const receipt = await executeSiteAction({
      action,
      args:
        action.name === 'persist_peer_link_binding'
          ? { slot: 'commerce_arbiter', targetUrl: './peers/commerce-arbiter/commerce_arbiter' }
          : { path: './agent-manifest.json' },
      requestWriteApproval: (summary) =>
        new Promise<boolean>((resolve) => {
          setPendingConsent({
            id: `act-${Date.now()}`,
            targetOrigin: typeof window !== 'undefined' ? window.location.origin : 'same-origin',
            peerUrl: action.name,
            networkName: 'Site Action',
            purpose: summary,
            payloadPreview: action.purpose,
          });
          consentResolveRef.current = resolve;
        }),
    });
    setActionReceipt(receipt);
  };

  const handleRunInteropSuite = async () => {
    setIsRunningInterop(true);
    try {
      setInteropResults(await runMvpInteropSuite());
    } finally {
      setIsRunningInterop(false);
    }
  };

  const handleRunPassK = async () => {
    if (!compiled) return;
    setIsRunningPassK(true);
    try {
      setPassKResult(
        await runPassKConsistencyCheck({
          networkName,
          brandName,
          sourceFormat,
          sourceText,
          preservedLinks,
          k: 3,
        })
      );
    } finally {
      setIsRunningPassK(false);
    }
  };

  const blockingFindings = useMemo(
    () =>
      (auditReport?.findings ?? []).filter(
        (f) => f.severity === 'CRITICAL' || f.severity === 'HIGH' || f.severity === 'WARN'
      ),
    [auditReport]
  );

  return (
    <div className="studio-shell">
      <header className="studio-header">
        <div className="brand-lockup">
          <div className="brand-mark">
            <ShieldCheck size={20} />
          </div>
          <div>
            <h1 className="brand-name">
              AgentGraph Sentinel
              <span className="badge badge-cyan mono" style={{ fontSize: 10.5, padding: '2px 8px' }}>
                MVP Profile 0.3
              </span>
            </h1>
            <p className="brand-tagline">
              Convert, verify, and run portable multi-agent websites in your browser
            </p>
          </div>
        </div>

        <div className="header-actions">
          {auditReport && (
            <span className={`badge ${auditReport.mvpGatePassed ? 'badge-pass' : 'badge-fail'}`}>
              <span className={`status-dot ${auditReport.mvpGatePassed ? 'pass' : 'fail'}`} />
              {auditReport.mvpGatePassed
                ? `Ready (${auditReport.score}/100)`
                : `${blockingFindings.length} Issue${blockingFindings.length === 1 ? '' : 's'} (${auditReport.score}/100)`}
            </span>
          )}
          <button
            type="button"
            className="btn btn-xs"
            disabled={!compiled}
            onClick={handleShareLink}
          >
            <Link2 size={13} />
            Share Link
          </button>
          <button
            type="button"
            className="btn btn-primary btn-xs"
            disabled={!compiled}
            onClick={handleDownloadZip}
          >
            <Download size={13} />
            Download .zip
          </button>
        </div>
      </header>

      <div className="toolbar-row">
        <nav className="segmented-nav" aria-label="Main workflow">
          <button
            type="button"
            className={`seg-btn ${activeTab === 'build' ? 'active' : ''}`}
            onClick={() => setActiveTab('build')}
          >
            <Workflow size={14} />
            1. Build
          </button>
          <button
            type="button"
            className={`seg-btn ${activeTab === 'verify' ? 'active' : ''}`}
            onClick={() => setActiveTab('verify')}
          >
            <ShieldCheck size={14} />
            2. Verify
            {blockingFindings.length > 0 && (
              <span className="seg-count" style={{ background: 'var(--rose-glow)', color: '#fda4af' }}>
                {blockingFindings.length}
              </span>
            )}
          </button>
          <button
            type="button"
            className={`seg-btn ${activeTab === 'run' ? 'active' : ''}`}
            onClick={() => setActiveTab('run')}
          >
            <Play size={14} />
            3. Test Run
          </button>
        </nav>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <label htmlFor="preset-select" style={{ fontSize: 12, color: 'var(--text-secondary)', fontWeight: 600 }}>
            Template:
          </label>
          <select
            id="preset-select"
            value={selectedPresetId}
            onChange={(e) => handleSelectPreset(e.target.value)}
            style={{ width: 'auto', minWidth: 220 }}
          >
            {SENTINEL_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label} ({p.badge})
              </option>
            ))}
          </select>
        </div>
      </div>

      {auditReport && !auditReport.mvpGatePassed && (
        <div
          className="finding-card CRITICAL"
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
          }}
        >
          <div>
            <div className="finding-top">
              This network has {blockingFindings.length} issue{blockingFindings.length === 1 ? '' : 's'} that block safe browser execution
            </div>
            <div className="finding-body">
              {blockingFindings
                .slice(0, 2)
                .map((f) => f.title)
                .join(' · ')}
            </div>
          </div>
          <button type="button" className="btn btn-primary btn-xs" onClick={handleAutoFix}>
            <Wand2 size={13} />
            Fix Issues Automatically
          </button>
        </div>
      )}

      {/* TAB 1: BUILD */}
      {activeTab === 'build' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <section className="panel architect-bar">
            <div className="panel-body" style={{ padding: '11px 14px', gap: 8 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                <span className="architect-pill">
                  <Wand2 size={12} />
                  NL Architect
                </span>
                <input
                  aria-label="Describe an agent network to generate"
                  type="text"
                  style={{ flex: '1 1 320px' }}
                  placeholder="Describe an agent team to generate (e.g. medical triage with drug check MCP & private patient ID)…"
                  value={nlPrompt}
                  onChange={(e) => setNlPrompt(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && nlPrompt.trim()) handleGenerateFromPrompt();
                  }}
                />
                <button
                  type="button"
                  className="btn btn-primary btn-xs"
                  onClick={handleGenerateFromPrompt}
                >
                  <Sparkles size={13} />
                  Generate
                </button>
                <button
                  type="button"
                  className="btn btn-xs"
                  onClick={() => setShowUrlImport((v) => !v)}
                >
                  <Upload size={13} />
                  Import URL
                </button>
              </div>
              {showUrlImport && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                  <input
                    aria-label="Remote GitHub, manifest, or network URL"
                    type="text"
                    style={{ flex: '1 1 320px' }}
                    placeholder="Paste GitHub blob/raw URL, agent-manifest.json, or .hocon/.json URL"
                    value={importUrl}
                    onChange={(e) => setImportUrl(e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn btn-xs"
                    disabled={isImportingUrl}
                    onClick={() => void handleImportFromUrl()}
                  >
                    {isImportingUrl ? 'Importing…' : 'Fetch & Load'}
                  </button>
                </div>
              )}
            </div>
          </section>

          <div className="split-2">
          <section className="panel">
            <div className="panel-head">
              <h2 className="panel-title">Edit Agent Network</h2>
              <div className="file-tabs">
                <button
                  type="button"
                  className={`file-tab ${authorMode === 'visual' ? 'active' : ''}`}
                  onClick={() => setAuthorMode('visual')}
                >
                  <Workflow size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                  Visual
                </button>
                <button
                  type="button"
                  className={`file-tab ${authorMode === 'code' ? 'active' : ''}`}
                  onClick={() => setAuthorMode('code')}
                >
                  <Code2 size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                  Code
                </button>
              </div>
            </div>

            <div className="panel-body">
              <div className="form-grid">
                <div className="field">
                  <label htmlFor="source-format">Input Format</label>
                  <select
                    id="source-format"
                    value={sourceFormat}
                    onChange={(e) => setSourceFormat(e.target.value as SourceFormat)}
                  >
                    <option value="productfind-swarm">ProductFind Swarm</option>
                    <option value="neuro-san-hocon">Neuro SAN HOCON</option>
                    <option value="google-adk">Google ADK YAML</option>
                    <option value="crewai">CrewAI YAML/JSON</option>
                    <option value="langgraph">LangGraph StateGraph</option>
                    <option value="resolved-json">Resolved JSON</option>
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="network-name">Network ID</label>
                  <input
                    id="network-name"
                    type="text"
                    value={networkName}
                    onChange={(e) => setNetworkName(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="brand-name">Site Title</label>
                  <input
                    id="brand-name"
                    type="text"
                    value={brandName}
                    onChange={(e) => setBrandName(e.target.value)}
                  />
                </div>
              </div>

              {authorMode === 'visual' && compiled ? (
                <VisualGraphBuilder
                  network={compiled.network}
                  onApplyNetwork={handleApplyVisualNetwork}
                />
              ) : (
                <div className="code-window">
                  <div className="code-bar">
                    <span className="mono" style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                      source.{sourceFormat === 'google-adk' || sourceFormat === 'crewai' ? 'yaml' : sourceFormat === 'neuro-san-hocon' ? 'hocon' : 'json'}
                    </span>
                    <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                      {sourceText.split('\n').length} lines
                    </span>
                  </div>
                  <textarea
                    aria-label="Source agent network text"
                    className="ide-textarea"
                    value={sourceText}
                    onChange={(e) => setSourceText(e.target.value)}
                  />
                </div>
              )}

              {compileError && (
                <div className="finding-card CRITICAL">
                  <div className="finding-top">Syntax Error</div>
                  <div className="finding-body mono">{compileError}</div>
                </div>
              )}

              {hardenLog.length > 0 && (
                <div className="finding-card PASS">
                  <div className="finding-top">Fixed {hardenLog.length} issues automatically</div>
                  <div className="finding-body">
                    {hardenLog.map((c, i) => (
                      <div key={i}>• {c.agent ? `${c.agent}: ` : ''}{c.action}</div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </section>

          <section className="panel">
            <div className="panel-head">
              <h2 className="panel-title">Generated Output</h2>
              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  type="button"
                  className="btn btn-xs"
                  disabled={!compiled}
                  onClick={() => {
                    void navigator.clipboard?.writeText(activeArtifactContent);
                    showToast(`Copied ${activeArtifactFilename}`);
                  }}
                >
                  <Copy size={12} />
                  Copy
                </button>
                <button
                  type="button"
                  className="btn btn-xs"
                  disabled={!compiled}
                  onClick={() => {
                    downloadTextFile(
                      activeArtifactFilename,
                      activeArtifactContent,
                      outputTab === 'html' ? 'text/html;charset=utf-8' : 'text/plain;charset=utf-8'
                    );
                    showToast(`Exported ${activeArtifactFilename}`);
                  }}
                >
                  <Download size={12} />
                  Save File
                </button>
              </div>
            </div>

            <div className="panel-body">
              <div className="code-window">
                <div className="code-bar">
                  <div className="file-tabs">
                    <button
                      type="button"
                      className={`file-tab ${outputTab === 'network' ? 'active' : ''}`}
                      onClick={() => setOutputTab('network')}
                    >
                      network.json
                    </button>
                    <button
                      type="button"
                      className={`file-tab ${outputTab === 'manifest' ? 'active' : ''}`}
                      onClick={() => setOutputTab('manifest')}
                    >
                      agent-manifest.json
                    </button>
                    <button
                      type="button"
                      className={`file-tab ${outputTab === 'adk_py' ? 'active' : ''}`}
                      onClick={() => setOutputTab('adk_py')}
                    >
                      adk_agent.py
                    </button>
                    <button
                      type="button"
                      className={`file-tab ${outputTab === 'hocon' ? 'active' : ''}`}
                      onClick={() => setOutputTab('hocon')}
                    >
                      .hocon
                    </button>
                    <button
                      type="button"
                      className={`file-tab ${outputTab === 'links' ? 'active' : ''}`}
                      onClick={() => setOutputTab('links')}
                    >
                      links.json
                    </button>
                    <button
                      type="button"
                      className={`file-tab ${outputTab === 'agent_card' ? 'active' : ''}`}
                      onClick={() => setOutputTab('agent_card')}
                    >
                      agent-card.json
                    </button>
                    <button
                      type="button"
                      className={`file-tab ${outputTab === 'html' ? 'active' : ''}`}
                      onClick={() => setOutputTab('html')}
                    >
                      index.html
                    </button>
                  </div>
                  <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                    {activeArtifactContent.split('\n').length} lines · {(activeArtifactContent.length / 1024).toFixed(1)} KB
                  </span>
                </div>
                <pre className="ide-pre" style={{ maxHeight: 510 }}>
                  {activeArtifactContent}
                </pre>
              </div>
            </div>
          </section>
          </div>
        </div>
      )}

      {/* TAB 2: VERIFY */}
      {activeTab === 'verify' && auditReport && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="split-2">
            <section className="panel">
              <div className="panel-head">
                <h2 className="panel-title">Agent Graph</h2>
                <span className="badge">front_man: {auditReport.frontMan || 'missing'}</span>
              </div>
              <div className="panel-body">
                <TopologyGraph graph={auditReport.graph} />
              </div>
            </section>

            <section className="panel">
              <div className="panel-head">
                <h2 className="panel-title">Safety &amp; Spec Check</h2>
                <span className={`badge ${auditReport.mvpGatePassed ? 'badge-pass' : 'badge-fail'}`}>
                  Score {auditReport.score}/100
                </span>
              </div>
              <div className="panel-body">
                {(() => {
                  const hasCycles = blockingFindings.some((f) => f.id.startsWith('CYCLE_'));
                  const hasInj = blockingFindings.some((f) => f.category === 'PROMPT_INJECTION');
                  const hasSlyLeak = blockingFindings.some((f) => f.category === 'SLY_DATA_PRIVACY');
                  const hasEntryErr = !auditReport.frontMan || blockingFindings.some((f) => f.id.includes('FRONT_MAN'));
                  return (
                    <>
                      <div className={`verify-hero ${auditReport.mvpGatePassed ? '' : 'is-fail'}`}>
                        <ScoreGauge score={auditReport.score} passed={auditReport.mvpGatePassed} />
                        <div style={{ flex: '1 1 220px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: 13.5, color: auditReport.mvpGatePassed ? '#6ee7b7' : '#fda4af' }}>
                            {auditReport.mvpGatePassed ? <CheckCircle2 size={15} /> : <ShieldAlert size={15} />}
                            {auditReport.mvpGatePassed
                              ? 'MVP Profile 0.3 Gate Passed'
                              : `${blockingFindings.length} Fail-Closed Issue${blockingFindings.length === 1 ? '' : 's'} Blocked`}
                          </div>
                          <div className="finding-body" style={{ marginTop: 4 }}>
                            {auditReport.mvpGatePassed
                              ? 'Valid entry agent, acyclic graph, bounded execution, zero prompt injections, and private context is isolated from peers.'
                              : 'Resolve blocking security or structural violations automatically before browser execution or static export.'}
                          </div>
                        </div>
                      </div>

                      <div className="posture-grid">
                        <div className={`posture-chip ${hasEntryErr ? 'fail' : 'pass'}`}>
                          {hasEntryErr ? <ShieldAlert size={12} /> : <CheckCircle2 size={12} />}
                          Entry: {hasEntryErr ? 'Invalid' : 'Valid'}
                        </div>
                        <div className={`posture-chip ${hasCycles ? 'fail' : 'pass'}`}>
                          {hasCycles ? <ShieldAlert size={12} /> : <CheckCircle2 size={12} />}
                          DAG: {hasCycles ? 'Cycle' : 'Acyclic'}
                        </div>
                        <div className={`posture-chip ${hasInj ? 'fail' : 'pass'}`}>
                          {hasInj ? <ShieldAlert size={12} /> : <CheckCircle2 size={12} />}
                          Prompt: {hasInj ? 'Flagged' : 'Clean'}
                        </div>
                        <div className={`posture-chip ${hasSlyLeak ? 'fail' : 'pass'}`}>
                          {hasSlyLeak ? <ShieldAlert size={12} /> : <CheckCircle2 size={12} />}
                          sly_data: {hasSlyLeak ? 'Exposed' : 'Isolated'}
                        </div>
                      </div>
                    </>
                  );
                })()}

                {blockingFindings.length > 0 && (
                  <div className="finding-stack">
                    {blockingFindings.map((f) => (
                      <div key={f.id} className={`finding-card ${f.severity}`}>
                        <div className="finding-top">
                          <span>{f.title}</span>
                          <span className={`badge ${f.severity === 'CRITICAL' ? 'badge-fail' : 'badge-warn'}`}>
                            {f.severity}
                          </span>
                        </div>
                        <div className="finding-body">{f.detail}</div>
                        {f.remediation && (
                          <div className="finding-body" style={{ color: '#6ee7b7' }}>
                            Fix: {f.remediation}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {auditReport.slyDataMatrix.length > 0 && (
                  <div className="table-scroll">
                    <table>
                      <thead>
                        <tr>
                          <th>Agent</th>
                          <th>Peer</th>
                          <th>Shared Fields</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {auditReport.slyDataMatrix.map((row, idx) => (
                          <tr key={idx}>
                            <td className="mono">{row.agent}</td>
                            <td className="mono">{row.target}</td>
                            <td className="mono">
                              {row.forwardedFields.length > 0 ? row.forwardedFields.join(', ') : '(none)'}
                            </td>
                            <td>
                              <span
                                className={`badge ${
                                  row.risk === 'LEAK_RISK' ? 'badge-fail' : 'badge-pass'
                                }`}
                              >
                                {row.risk === 'LEAK_RISK' ? 'LEAK RISK' : 'ISOLATED'}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {efficiencyReport && (
                  <div className="cruse-card">
                    <div className="cruse-head">
                      <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <Zap size={14} color="#22d3ee" />
                        Efficiency Grade: {efficiencyReport.grade}
                      </span>
                      <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                        <span className="badge mono">
                          ~{efficiencyReport.estimatedTokensPerRun} tok/run · ${efficiencyReport.estimatedCostPer1kRunsUsd}/1k
                        </span>
                        {efficiencyReport.suggestions.length > 0 && (
                          <button
                            type="button"
                            className="btn btn-primary btn-xs"
                            onClick={handleOptimizeEfficiency}
                          >
                            Optimize
                          </button>
                        )}
                      </div>
                    </div>
                    {efficiencyReport.suggestions.length > 0 ? (
                      <div className="finding-body">
                        {efficiencyReport.suggestions.map((s) => (
                          <div key={s.id}>• [{s.impact}] {s.title}</div>
                        ))}
                      </div>
                    ) : (
                      <div className="finding-body" style={{ color: '#6ee7b7' }}>
                        0 orphan agents, compact prompts, flash model routing, and fallback chain configured.
                      </div>
                    )}
                  </div>
                )}
              </div>
            </section>
          </div>

          {/* Tucked Advanced Tools */}
          {cognitiveReport && (
            <details className="adv-drawer">
              <summary>
                <span>Advanced: Reasoning Analysis &amp; Alternative Fixes (ToT · ReAct · CoT)</span>
                <ChevronDown size={15} />
              </summary>
              <div className="adv-body">
                <CognitiveReasoningHub
                  reasoning={cognitiveReport}
                  onAdoptTotBranch={(nextNet, strategyName) =>
                    handleApplyVisualNetwork(nextNet, `Adopted ${strategyName}`)
                  }
                />
              </div>
            </details>
          )}

          <details className="adv-drawer">
            <summary>
              <span>Advanced: Simulate Security Attacks, Snapshot Diff, ECDSA Signing &amp; Compliance Self-Test</span>
              <ChevronDown size={15} />
            </summary>
            <div className="adv-body">
              <div className="attack-grid">
                {RED_TEAM_ATTACKS.map((atk) => (
                  <button
                    key={atk.id}
                    type="button"
                    className="attack-btn"
                    onClick={() => handleInjectAttack(atk.id, atk.name)}
                  >
                    <div style={{ fontSize: 12, fontWeight: 600 }}>Inject: {atk.name}</div>
                    <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 2 }}>
                      {atk.description}
                    </div>
                  </button>
                ))}
              </div>

              <EccLabPanel
                bundlePayloadJson={
                  compiled
                    ? JSON.stringify({
                        manifest: compiled.manifest,
                        network: compiled.network,
                        links: compiled.links,
                      })
                    : '{}'
                }
                snapshots={snapshots}
                instincts={instincts}
                onRollbackSnapshot={handleRollbackSnapshot}
                onLearnFromPrompt={handleLearnFromPrompt}
                onToggleInstinct={handleToggleInstinct}
                onApplyInstincts={handleApplyInstincts}
                onResetInstincts={() => {
                  setInstincts(resetInstincts());
                  showToast('Reset rules');
                }}
              />

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-xs"
                  disabled={isRunningInterop}
                  onClick={() => void handleRunInteropSuite()}
                >
                  <RefreshCw size={12} />
                  {isRunningInterop ? 'Running Spec §6 Suite…' : 'Run Spec §6 Self-Test'}
                </button>
                <button
                  type="button"
                  className="btn btn-xs"
                  disabled={isRunningPassK || !compiled}
                  onClick={() => void handleRunPassK()}
                >
                  {isRunningPassK ? 'Running pass^3…' : 'Run pass^3 Stability Check'}
                </button>
              </div>

              {passKResult && (
                <div className={`finding-card ${passKResult.verdict === 'PASS' ? 'PASS' : 'CRITICAL'}`}>
                  <div className="finding-top">
                    pass^{passKResult.k}: {passKResult.verdict} ({passKResult.passedRuns}/{passKResult.k})
                  </div>
                  <div className="finding-body mono">
                    Deterministic SHA-256 parity: {String(passKResult.deterministicReceiptMatch)} ({passKResult.elapsedMs}ms)
                  </div>
                </div>
              )}

              {interopResults.length > 0 && (
                <div className="split-2">
                  {interopResults.map((chk) => (
                    <div key={chk.id} className={`finding-card ${chk.passed ? 'PASS' : 'CRITICAL'}`}>
                      <div className="finding-top">
                        <span>{chk.title}</span>
                        <span className={`badge ${chk.passed ? 'badge-pass' : 'badge-fail'}`}>
                          {chk.passed ? 'PASS' : 'FAIL'}
                        </span>
                      </div>
                      <div className="finding-body">{chk.evidence}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </details>
        </div>
      )}

      {/* TAB 3: TEST RUN */}
      {activeTab === 'run' && (
        <div className="split-2">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <section className="panel">
              <div className="panel-head">
                <h2 className="panel-title">Run Network in Browser</h2>
                {routerConfig.mode === 'byok' && (
                  <button type="button" className="btn btn-xs" onClick={handleClearRouter}>
                    <Trash2 size={12} />
                    Clear Key
                  </button>
                )}
              </div>
              <div className="panel-body">
                <div className="file-tabs">
                  <button
                    type="button"
                    className={`file-tab ${routerConfig.mode === 'sandbox-mock' ? 'active' : ''}`}
                    onClick={() => handleSaveRouter(DEFAULT_ROUTER_CONFIG)}
                  >
                    Demo Mode (No API Key)
                  </button>
                  <button
                    type="button"
                    className={`file-tab ${
                      routerConfig.mode === 'byok' && routerConfig.baseUrl.includes('otari') ? 'active' : ''
                    }`}
                    onClick={() =>
                      handleSaveRouter({
                        ...OTARI_PRESET_ROUTER,
                        apiKey: routerConfig.apiKey,
                      })
                    }
                  >
                    Mozilla Otari
                  </button>
                  <button
                    type="button"
                    className={`file-tab ${
                      routerConfig.mode === 'byok' && !routerConfig.baseUrl.includes('otari') ? 'active' : ''
                    }`}
                    onClick={() =>
                      handleSaveRouter({
                        mode: 'byok',
                        baseUrl: 'https://api.openai.com/v1',
                        model: 'gpt-4o-mini',
                        apiKey: routerConfig.apiKey,
                        label: 'OpenAI-Compatible BYOK',
                      })
                    }
                  >
                    OpenAI Key
                  </button>
                </div>

                {routerConfig.mode === 'byok' && (
                  <>
                    <div className="form-grid">
                      <div className="field">
                        <label htmlFor="router-url">Router URL</label>
                        <input
                          id="router-url"
                          type="text"
                          value={routerConfig.baseUrl}
                          onChange={(e) => handleSaveRouter({ ...routerConfig, baseUrl: e.target.value })}
                        />
                      </div>
                      <div className="field">
                        <label htmlFor="router-model">Model</label>
                        <input
                          id="router-model"
                          type="text"
                          value={routerConfig.model}
                          onChange={(e) => handleSaveRouter({ ...routerConfig, model: e.target.value })}
                        />
                      </div>
                      <div className="field">
                        <label htmlFor="router-key">
                          <KeyRound size={11} style={{ verticalAlign: 'middle', marginRight: 3 }} />
                          API Key (stays in browser)
                        </label>
                        <input
                          id="router-key"
                          type="password"
                          placeholder="otk_... or sk-..."
                          value={routerConfig.apiKey}
                          onChange={(e) => handleSaveRouter({ ...routerConfig, apiKey: e.target.value })}
                        />
                      </div>
                    </div>
                    {OTARI_BROKEN_MODELS.has(routerConfig.model) && (
                      <div className="finding-card HIGH">
                        <div className="finding-top">Switch Otari Model</div>
                        <div className="finding-body">
                          "{routerConfig.model}" fails on Otari with HTTP 400. Use alibaba/qwen3.8-flash instead.
                        </div>
                      </div>
                    )}
                  </>
                )}

                {compiled?.network.metadata?.sample_queries &&
                  compiled.network.metadata.sample_queries.length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {compiled.network.metadata.sample_queries.map((sq, idx) => (
                        <button
                          key={idx}
                          type="button"
                          className="btn btn-xs"
                          onClick={() => setQueryText(sq)}
                        >
                          Try: {sq.length > 48 ? `${sq.slice(0, 45)}…` : sq}
                        </button>
                      ))}
                    </div>
                  )}

                <div className="field">
                  <label htmlFor="runtime-query">What should the network do?</label>
                  <textarea
                    id="runtime-query"
                    rows={3}
                    value={queryText}
                    onChange={(e) => setQueryText(e.target.value)}
                  />
                </div>

                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={isRunning || !compiled}
                    onClick={() => void handleRunInBrowser()}
                  >
                    <Play size={14} />
                    {isRunning ? 'Running…' : 'Run Network'}
                  </button>
                  {isRunning && (
                    <button
                      type="button"
                      className="btn btn-danger"
                      onClick={() => abortRef.current?.abort()}
                    >
                      <Square size={14} />
                      Stop
                    </button>
                  )}
                </div>

                {runtimeResult && (
                  <div className="code-window">
                    <div className="code-bar">
                      <span className="mono" style={{ fontSize: 11, color: '#34d399' }}>
                        Response {runtimeResult.telemetry ? `· ${runtimeResult.telemetry.elapsedMs}ms` : ''}
                      </span>
                    </div>
                    <pre className="ide-pre" style={{ maxHeight: 220 }}>
                      {runtimeResult.answer}
                    </pre>
                  </div>
                )}
              </div>
            </section>

            <details className="adv-drawer">
              <summary>
                <span>Advanced: Private Data Values, Peer URL Checker &amp; Site Actions</span>
                <ChevronDown size={15} />
              </summary>
              <div className="adv-body">
                <div className="split-2">
                  <div className="field">
                    <label htmlFor="private-budget">Private Budget (never sent to peers)</label>
                    <input
                      id="private-budget"
                      type="text"
                      value={privateBudget}
                      onChange={(e) => setPrivateBudget(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="private-sess">Shared Session ID</label>
                    <input
                      id="private-sess"
                      type="text"
                      value={privateSessionId}
                      onChange={(e) => setPrivateSessionId(e.target.value)}
                    />
                  </div>
                </div>

                <div className="field">
                  <label>Check Any Open Agentic Website URL</label>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input
                      aria-label="Peer network URL"
                      type="text"
                      value={peerProbeUrl}
                      onChange={(e) => setPeerProbeUrl(e.target.value)}
                    />
                    <button
                      type="button"
                      className="btn"
                      disabled={isProbingPeer}
                      onClick={() => void handleProbePeer(peerProbeUrl)}
                    >
                      <Globe size={13} />
                      Check
                    </button>
                  </div>
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  <button
                    type="button"
                    className="btn btn-xs"
                    onClick={() => void handleProbePeer('./peers/commerce-arbiter/commerce_arbiter')}
                  >
                    Clean Peer Example
                  </button>
                  <button
                    type="button"
                    className="btn btn-xs"
                    onClick={() => void handleProbePeer('./peers/rogue-deal-peer/rogue_deal')}
                  >
                    Malicious Peer Example
                  </button>
                  <button
                    type="button"
                    className="btn btn-xs"
                    onClick={() => void handleProbePeer('https://agent-atlas-phi.vercel.app/agent_atlas')}
                  >
                    Live: Agent Atlas
                  </button>
                </div>

                {peerProbeError && (
                  <div className="finding-card CRITICAL">
                    <div className="finding-top">Could Not Reach Peer</div>
                    <div className="finding-body mono">{peerProbeError}</div>
                  </div>
                )}

                {peerProbeResult && (
                  <div className={`finding-card ${peerProbeResult.audit.mvpGatePassed ? 'PASS' : 'CRITICAL'}`}>
                    <div className="finding-top">
                      <span>{peerProbeResult.networkName}</span>
                      <span
                        className={`badge ${
                          peerProbeResult.audit.mvpGatePassed ? 'badge-pass' : 'badge-fail'
                        }`}
                      >
                        {peerProbeResult.audit.mvpGatePassed ? 'SAFE' : 'BLOCKED'} ({peerProbeResult.audit.score}/100)
                      </span>
                    </div>
                    <div className="finding-body mono">{peerProbeResult.manifestUrl}</div>
                  </div>
                )}

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {DEFAULT_SITE_ACTIONS.map((act) => (
                    <button
                      key={act.name}
                      type="button"
                      className="btn btn-xs"
                      onClick={() => void handleExecuteSiteAction(act)}
                    >
                      {act.name} ({act.effect})
                    </button>
                  ))}
                </div>
                {actionReceipt && (
                  <div className="receipt-strip">
                    {actionReceipt.action}: {actionReceipt.status} — {actionReceipt.detail}
                  </div>
                )}
              </div>
            </details>
          </div>

          <section className="panel">
            <div className="panel-head">
              <h2 className="panel-title">
                <Lock size={15} />
                Execution &amp; Privacy Log
              </h2>
              <span className="badge">{traces.length} steps</span>
            </div>
            <div className="panel-body">
              <div className="runtime-pill-bar">
                <span className="badge badge-pass">
                  <ShieldCheck size={11} />
                  Zero-Leak Firewall
                </span>
                <span className="badge badge-cyan">
                  <KeyRound size={11} />
                  BYOK Isolated Locally
                </span>
                <span className="badge badge-violet">
                  <Globe size={11} />
                  Origin Consent Gate
                </span>
              </div>
              {traces.length === 0 ? (
                <div className="receipt-strip" style={{ padding: 28, textAlign: 'center' }}>
                  Click <strong>Run Network</strong> to test your agents in the browser and verify private fields stay protected.
                </div>
              ) : (
                <>
                  <div className="timeline">
                    {traces.map((t) => {
                      const cls =
                        t.kind === 'SECURITY_BLOCK' || t.kind === 'CONSENT_DENIED' || t.kind === 'BUDGET_STOP'
                          ? 'is-block'
                          : t.kind === 'CONSENT_PROMPT'
                            ? 'is-consent'
                            : '';
                      return (
                        <div key={t.id} className={`timeline-node ${cls}`}>
                          <div
                            style={{
                              display: 'flex',
                              flexWrap: 'wrap',
                              justifyContent: 'space-between',
                              gap: 6,
                              marginBottom: 4,
                            }}
                          >
                            <span className="mono" style={{ fontSize: 12, fontWeight: 700, color: '#6ee7b7' }}>
                              #{t.step} {t.actor}
                            </span>
                            <span className="badge">{t.kind}</span>
                          </div>
                          <div style={{ fontSize: 12, color: 'var(--text-secondary)', overflowWrap: 'anywhere' }}>
                            {t.detail}
                          </div>
                          {t.slyDataSnapshot && (
                            <div className="sly-diff-grid">
                              <div className="sly-diff-col" style={{ borderColor: 'rgba(16, 185, 129, 0.35)' }}>
                                <div style={{ color: '#34d399' }}>SHARED</div>
                                <div>{t.slyDataSnapshot.forwardedKeys.join(', ') || 'none'}</div>
                              </div>
                              <div className="sly-diff-col" style={{ borderColor: 'rgba(244, 63, 94, 0.35)' }}>
                                <div style={{ color: '#fb7185' }}>BLOCKED</div>
                                <div>{t.slyDataSnapshot.strippedKeys.join(', ') || 'none'}</div>
                              </div>
                              <div className="sly-diff-col">
                                <div style={{ color: 'var(--text-muted)' }}>KEY SENT?</div>
                                <div>{t.slyDataSnapshot.byokKeyPresentAtPeer ? 'YES' : 'NO'}</div>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {runtimeResult?.cruseComponents && runtimeResult.cruseComponents.length > 0 && (
                    <details className="adv-drawer" style={{ marginTop: 6 }}>
                      <summary>
                        <span>Structured Summary Cards (CRUSE)</span>
                        <ChevronDown size={15} />
                      </summary>
                      <div className="adv-body">
                        <CruseRenderer components={runtimeResult.cruseComponents} />
                      </div>
                    </details>
                  )}
                </>
              )}
            </div>
          </section>
        </div>
      )}

      {pendingConsent && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="consent-title">
          <div className="modal-panel">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <AlertTriangle size={20} color="#f59e0b" />
              <h2 id="consent-title" style={{ margin: 0, fontSize: 15.5 }}>
                Allow External Request?
              </h2>
            </div>
            <div className="receipt-strip">
              <div>
                <strong>Origin:</strong> {pendingConsent.targetOrigin}
              </div>
              <div>
                <strong>Target:</strong> {pendingConsent.peerUrl}
              </div>
              <div>
                <strong>Reason:</strong> {pendingConsent.purpose}
              </div>
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              Your API key and private budget never leave your browser.
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="btn btn-danger" onClick={() => handleConsentDecision(false)}>
                Deny
              </button>
              <button type="button" className="btn btn-primary" onClick={() => handleConsentDecision(true)}>
                Allow
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}

export default App;
