# AgentGraph Sentinel

**Convert, Verify & Run Portable Multi-Agent Websites (MVP Profile 0.3) in the Browser.**

Built for the **Cognizant Open Agentic Web Challenge** (Tenet 1 · Portable Multi-Agent Websites), **AgentGraph Sentinel** is a 100% client-side studio, fail-closed security auditor (**AgentWebShield**), and live runtime for designing, verifying, cryptographically signing, and exporting multi-agent websites.

---

## Core Capabilities

- **6-Format Universal Compiler (`src/sentinel/transpiler.ts`, `hoconParser.ts`)**  
  Parses and compiles `neuro-san-hocon`, `google-adk`, `productfind-swarm`, `crewai`, `langgraph`, and `resolved-json` into **MVP Profile 0.3** bundles (`agent-manifest.json`, `<network>.network.json`, `links.json`, `.well-known/agent-card.json`, `.well-known/nsdeploy.json`).
- **Bidirectional Exporters (`src/sentinel/converters.ts`)**  
  Converts resolved networks back into **Neuro SAN `.hocon`** and runnable **Google ADK Python (`agent.py`)** while preserving `sub_agents` ordering and `sly_data` isolation notes.
- **AgentWebShield & Auto-Harden (`src/sentinel/auditor.ts`, `hardener.ts`)**  
  Detects unresolved `front_man` targets, delegation cycles, prompt-injection patterns (`INJ_OVERRIDE`, `INJ_KEY_EXFIL`, `INJ_EXFIL_URL`, `INJ_BYPASS_CONSENT`), sensitive `sly_data` exposure, unbounded execution, and insecure peer URLs — with one-click hardening and red-team attack simulation.
- **Cognitive Reasoning Hub (`src/sentinel/reasoningEngine.ts`)**  
  Evaluates network safety and fixes with **Chain-of-Thought (CoT)** spec verification, **Tree-of-Thought (ToT)** strategy branching, and grounded **ReAct** execution traces.
- **ECC Snapshot & Instinct Lab (`src/sentinel/eccEngine.ts`)**  
  Captures SHA-256 graph snapshots, applies persistent safety instincts (such as `INST-ECC-SLY-DENY-DEFAULT` and `INST-ECC-FINITE-BOUNDS`), and runs `Pass@k` deterministic receipt checks.
- **WebCrypto Attestation & Zero-Dependency `.zip` Bundle (`src/sentinel/crypto.ts`, `zipExport.ts`)**  
  Signs manifests in-browser with **ECDSA P-256** + SHA-256 SRI digests and packages a 9-file deployable `.zip` archive (`index.html`, `agent-manifest.json`, `<slug>.network.json`, `<slug>.hocon`, `<slug>_adk_agent.py`, `links.json`, `vercel.json`, `.well-known/agent-card.json`, `.well-known/nsdeploy.json`).
- **Browser Runtime + Mozilla Otari + Origin Consent (`src/sentinel/runtime.ts`)**  
  Runs networks in deterministic simulation mode or via BYOK **Mozilla Otari** (`/api/v1`), enforcing per-origin user consent before cross-origin peer delegation and rendering **CRUSE** dynamic UI responses (`src/components/CruseRenderer.tsx`).

---

## Project Structure

```text
agentgraph-sentinel/
├── public/                        # Live hosted MVP Profile 0.3 site & test peers
│   ├── agent-manifest.json
│   ├── agentgraph_sentinel.network.json
│   ├── links.json
│   ├── site-actions.js
│   ├── bridge/action-bridge.html
│   ├── .well-known/{agent-card.json,nsdeploy.json,nsdeploy-agent.json}
│   └── peers/{commerce-arbiter,rogue-deal-peer}/
├── src/
│   ├── App.tsx                    # 3-phase studio UI (1. Build, 2. Verify, 3. Run)
│   ├── components/                # TopologyGraph, VisualGraphBuilder, CruseRenderer, CognitiveReasoningHub, EccLabPanel
│   └── sentinel/                  # Transpiler, auditor, hardener, reasoningEngine, eccEngine, crypto, zipExport, runtime
├── demo/                          # Devpost submission assets
│   ├── AgentGraph_Sentinel_Thumbnail.png
│   ├── AgentGraph_Sentinel_Visuals_NoAI.mp4
│   ├── DEMO_SCRIPT.md
│   └── merge_voiceover.py
├── DEVPOST.md                     # Copy-paste Devpost overview, story & tags
└── vercel.json                    # Static CORS headers for cross-origin agent fetching
```

---

## Local Development & Verification

```bash
npm install
npm run dev      # Start Vite dev server
npm test         # Run Vitest unit tests (src/sentinel/__tests__/sentinel.test.ts)
npm run build    # TypeScript check (tsc -b) + production bundle (vite build)
```

---

## Devpost Submission Assets

- Submission copy, story, and `Built with` tags: [`DEVPOST.md`](DEVPOST.md)
- 3:2 Thumbnail (`1200×800` PNG): `demo/AgentGraph_Sentinel_Thumbnail.png`
- Silent 1080p demo track + human voiceover script: `demo/AgentGraph_Sentinel_Visuals_NoAI.mp4` + `demo/DEMO_SCRIPT.md` + `demo/merge_voiceover.py`
