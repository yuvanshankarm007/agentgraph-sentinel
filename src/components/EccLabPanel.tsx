import { useMemo, useState } from 'react';
import { Brain, GitCompare, History, Key, RotateCcw, ShieldAlert, ShieldCheck, Sparkles, Trash2 } from 'lucide-react';
import {
  signWithEcdsaP256,
  verifyEcdsaP256,
  type EcdsaAttestation,
} from '../sentinel/crypto';
import {
  computeLineDiff,
  type EccInstinct,
  type GraphSnapshot,
} from '../sentinel/eccEngine';

interface EccLabPanelProps {
  bundlePayloadJson: string;
  snapshots: GraphSnapshot[];
  instincts: EccInstinct[];
  onRollbackSnapshot: (snap: GraphSnapshot) => void;
  onLearnFromPrompt: (prompt: string) => void;
  onToggleInstinct: (ruleId: string) => void;
  onApplyInstincts: () => void;
  onResetInstincts: () => void;
}

export function EccLabPanel({
  bundlePayloadJson,
  snapshots,
  instincts,
  onRollbackSnapshot,
  onLearnFromPrompt,
  onToggleInstinct,
  onApplyInstincts,
  onResetInstincts,
}: EccLabPanelProps) {
  const [policyInput, setPolicyInput] = useState<string>(
    'Enforce 25s timeout, no wildcards in sly_data, grounded only'
  );
  const [beforeId, setBeforeId] = useState<string>('');
  const [afterId, setAfterId] = useState<string>('');
  const [attestation, setAttestation] = useState<EcdsaAttestation | null>(null);
  const [verifyStatus, setVerifyStatus] = useState<{ valid: boolean; reason: string } | null>(null);

  const handleSignBundle = async () => {
    const signed = await signWithEcdsaP256(bundlePayloadJson);
    setAttestation(signed);
    const verified = await verifyEcdsaP256(bundlePayloadJson, signed);
    setVerifyStatus(verified);
  };

  const handleVerifyClean = async () => {
    if (!attestation) return;
    setVerifyStatus(await verifyEcdsaP256(bundlePayloadJson, attestation));
  };

  const handleSimulateTamper = async () => {
    if (!attestation) return;
    const tampered = `${bundlePayloadJson.slice(0, -1)}${bundlePayloadJson.endsWith('}') ? ' ' : '}'}`;
    setVerifyStatus(await verifyEcdsaP256(tampered, attestation));
  };

  const resolvedBefore =
    snapshots.find((s) => s.snapshotId === beforeId) ??
    (snapshots.length >= 2 ? snapshots[1] : snapshots[0]);
  const resolvedAfter =
    snapshots.find((s) => s.snapshotId === afterId) ?? snapshots[0];

  const diffLines = useMemo(() => {
    if (!resolvedBefore || !resolvedAfter) return [];
    return computeLineDiff(resolvedBefore.sourceText, resolvedAfter.sourceText);
  }, [resolvedBefore, resolvedAfter]);

  const changedCount = diffLines.filter((d) => d.kind !== 'same').length;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Top: WebCrypto ECDSA P-256 Attestation & 1-Byte Tamper Lab */}
      <section className="panel">
        <div className="panel-head">
          <h2 className="panel-title">
            <Key size={15} color="#a78bfa" />
            WebCrypto ECDSA P-256 Manifest Attestation &amp; 1-Byte Tamper Detector
          </h2>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            <button type="button" className="btn btn-primary btn-xs" onClick={() => void handleSignBundle()}>
              <ShieldCheck size={12} />
              Sign Active Bundle (ECDSA P-256)
            </button>
            <button
              type="button"
              className="btn btn-xs"
              disabled={!attestation}
              onClick={() => void handleVerifyClean()}
            >
              Verify Clean
            </button>
            <button
              type="button"
              className="btn btn-danger btn-xs"
              disabled={!attestation}
              onClick={() => void handleSimulateTamper()}
            >
              <ShieldAlert size={12} />
              Simulate 1-Byte Tamper
            </button>
          </div>
        </div>
        <div className="panel-body">
          {!attestation ? (
            <div className="receipt-strip">
              Click <strong>Sign Active Bundle</strong> to mint an in-browser WebCrypto ECDSA P-256 keypair and sign the compiled manifest + network bundle, then test 1-byte tamper rejection.
            </div>
          ) : (
            <div className={`finding-card ${verifyStatus?.valid ? 'PASS' : 'CRITICAL'}`}>
              <div className="finding-top">
                <span>
                  {verifyStatus?.valid ? 'SIGNATURE VALID (ECDSA-P256-SHA256)' : 'SIGNATURE INVALID — TAMPERED'}
                </span>
                <span className={`badge ${verifyStatus?.valid ? 'badge-pass' : 'badge-fail'}`}>
                  {verifyStatus?.valid ? 'VERIFIED' : 'REJECTED'}
                </span>
              </div>
              <div className="finding-body mono">
                {verifyStatus?.reason}
                <br />
                sig: {attestation.signatureBase64.slice(0, 48)}… · signedAt: {attestation.signedAt}
              </div>
            </div>
          )}
        </div>
      </section>

      <div className="split-2">
      {/* Left: SHA-256 Snapshot Guard & Line Diff */}
      <section className="panel">
        <div className="panel-head">
          <h2 className="panel-title">
            <History size={15} color="#22d3ee" />
            ECC Immutable SHA-256 Snapshot Guard
          </h2>
          <span className="badge badge-cyan">{snapshots.length} checkpoints</span>
        </div>
        <div className="panel-body">
          <div className="finding-stack" style={{ maxHeight: 220 }}>
            {snapshots.map((snap, idx) => (
              <div
                key={`${snap.snapshotId}-${idx}`}
                className={`finding-card ${snap.mvpGatePassed ? 'PASS' : 'CRITICAL'}`}
              >
                <div className="finding-top">
                  <span>
                    <span className="mono">{snap.snapshotId}</span> · {snap.label}
                  </span>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    <span className={`badge ${snap.mvpGatePassed ? 'badge-pass' : 'badge-fail'}`}>
                      {snap.score}/100
                    </span>
                    {idx > 0 && (
                      <button
                        type="button"
                        className="btn btn-xs"
                        onClick={() => onRollbackSnapshot(snap)}
                      >
                        <RotateCcw size={11} />
                        Rollback
                      </button>
                    )}
                  </div>
                </div>
                <div className="finding-body mono">
                  sha256:{snap.sha256.slice(0, 20)}… · {snap.networkName} ({snap.sourceFormat})
                </div>
              </div>
            ))}
          </div>

          {snapshots.length >= 2 && resolvedBefore && resolvedAfter && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <span style={{ fontSize: 12, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <GitCompare size={14} color="#a78bfa" />
                  Graph Diff ({changedCount} changed lines)
                </span>
              </div>
              <div className="split-2">
                <div className="field">
                  <label>Before Snapshot</label>
                  <select
                    value={resolvedBefore.snapshotId}
                    onChange={(e) => setBeforeId(e.target.value)}
                  >
                    {snapshots.map((s, idx) => (
                      <option key={`${s.snapshotId}-b-${idx}`} value={s.snapshotId}>
                        {s.snapshotId} — {s.label} ({s.score}/100)
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label>After Snapshot</label>
                  <select
                    value={resolvedAfter.snapshotId}
                    onChange={(e) => setAfterId(e.target.value)}
                  >
                    {snapshots.map((s, idx) => (
                      <option key={`${s.snapshotId}-a-${idx}`} value={s.snapshotId}>
                        {s.snapshotId} — {s.label} ({s.score}/100)
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="code-window">
                <div className="code-bar">
                  <span className="mono" style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                    diff {resolvedBefore.snapshotId} → {resolvedAfter.snapshotId}
                  </span>
                </div>
                <div className="diff-scroll">
                  {diffLines.map((line, i) => (
                    <div key={i} className={`diff-line ${line.kind}`}>
                      <span style={{ opacity: 0.65, marginRight: 8 }}>
                        {line.kind === 'added' ? '+' : line.kind === 'removed' ? '-' : ' '}
                      </span>
                      {line.line}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Right: Continuous Learning v2 Instinct Vault & Prompt Constraint Learner */}
      <section className="panel">
        <div className="panel-head">
          <h2 className="panel-title">
            <Brain size={15} color="#10b981" />
            ECC Continuous Learning v2 Instinct Vault
          </h2>
          <div style={{ display: 'flex', gap: 6 }}>
            <button type="button" className="btn btn-primary btn-xs" onClick={onApplyInstincts}>
              <Sparkles size={12} />
              Apply to Graph
            </button>
            <button type="button" className="btn btn-danger btn-xs" onClick={onResetInstincts}>
              <Trash2 size={12} />
              Reset
            </button>
          </div>
        </div>
        <div className="panel-body">
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              aria-label="Learn negative constraint from prompt"
              type="text"
              value={policyInput}
              onChange={(e) => setPolicyInput(e.target.value)}
              placeholder="e.g. Enforce 20s timeout, no wildcards, https only"
            />
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => onLearnFromPrompt(policyInput)}
            >
              Learn Instinct
            </button>
          </div>

          <div className="finding-stack" style={{ maxHeight: 420 }}>
            {instincts.map((inst) => (
              <div
                key={inst.ruleId}
                className={`finding-card ${inst.enabled ? 'PASS' : 'WARN'}`}
              >
                <div className="finding-top">
                  <span>
                    <span className="mono">{inst.ruleId}</span> · {inst.category}
                  </span>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    <span className={`badge ${inst.promoted ? 'badge-pass' : 'badge-violet'}`}>
                      conf {inst.confidence.toFixed(2)} {inst.promoted ? '· PROMOTED' : ''}
                    </span>
                    <button
                      type="button"
                      className="btn btn-xs"
                      onClick={() => onToggleInstinct(inst.ruleId)}
                    >
                      {inst.enabled ? 'Enabled' : 'Disabled'}
                    </button>
                  </div>
                </div>
                <div className="finding-body">{inst.reason}</div>
                <div className="finding-body mono" style={{ opacity: 0.75 }}>
                  pattern: {inst.pattern} · triggers: {inst.triggersCount}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>
      </div>
    </div>
  );
}
