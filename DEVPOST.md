# AgentGraph Sentinel — Devpost Submission Pack

> **Submission Target Check:** Submit to **Cognizant Open Agentic Web Challenge** (`https://cognizant-agenticweb.devpost.com/`).  
> Track: **Tenet 1 · Portable Multi-Agent Websites (MVP Profile 0.3)**

---

## 1. General Info (Copy-Paste Ready)

- **Project name** (`19 / 60` chars):
```text
AgentGraph Sentinel
```

- **Elevator pitch** (`186 / 200` chars):
```text
Compile, audit & run portable multi-agent sites in-browser: convert ADK, CrewAI, LangGraph & HOCON to MVP Profile 0.3 with fail-closed security, ECDSA P-256 signing & sly_data isolation.
```

- **Thumbnail (3:2 ratio, `1200×800` PNG, `61,489` bytes)**:  
  Upload `demo/AgentGraph_Sentinel_Thumbnail.png`

- **Image Gallery (all 3:2 ratio, `1200×800` PNGs, under 420 KB each)**:
  1. `demo/gallery/01_build_visual_dag.png`
  2. `demo/gallery/02_verify_autofix_shield.png`
  3. `demo/gallery/03_reasoning_cot_tot_ecdsa.png`
  4. `demo/gallery/04_runtime_execution_cruse.png`

---

## 2. Built With Tags

`react`, `typescript`, `vite`, `neuro-san`, `mcp`, `webcrypto`, `mozilla-otari`, `google-adk`, `crewai`, `langgraph`

---

## 3. Project Story (Markdown for Devpost "About the project")

> Copy everything below into Devpost's **Project Story** markdown editor:

```markdown
## Inspiration
The Open Agentic Web turns ordinary websites into live, composable multi-agent systems (`agent-manifest.json`, `<network>.network.json`, `links.json`, `.well-known/agent-card.json`, and `.well-known/nsdeploy.json`). Yet teams already build agent graphs in disparate formats — **Neuro SAN HOCON**, **Google ADK**, **CrewAI**, **LangGraph**, and **ProductFind Swarm YAML** — and manually translating, linking cross-origin peers, preventing `sly_data` secret leaks, and hosting CORS-safe static bundles is error-prone.

We built **AgentGraph Sentinel** so anyone can design, convert, cryptographically verify, harden, and run an **MVP Profile 0.3** multi-agent website **100% client-side in the browser** — with zero backend infrastructure required.

## What it does
**AgentGraph Sentinel** is a browser-native IDE, security firewall (**AgentWebShield**), and live multi-agent runtime organized into three streamlined workspaces:

1. **Build & Edit (`1. Build`)**
   - **Natural-Language Architect & Presets:** Describe a multi-agent workflow or load domain presets, then edit interactively on a drag-and-drop **Visual DAG Builder** or via code.
   - **Universal Framework Transpiler:** Parses and compiles **6 source formats** (`neuro-san-hocon`, `google-adk`, `productfind-swarm`, `crewai`, `langgraph`, `resolved-json`) into resolved **MVP Profile 0.3** JSON + `agent-manifest.json` + `links.json` + `.well-known/agent-card.json` + `.well-known/nsdeploy.json`.
   - **Bidirectional Converters:** Export resolved networks back to **Neuro SAN `.hocon`** authoring format or runnable **Google ADK Python (`agent.py`)** while preserving sub-agent hierarchies and `sly_data` isolation notes.

2. **Verify & Harden (`2. Verify`)**
   - **AgentWebShield & One-Click Auto-Fix:** Audits agent graphs for unresolved `front_man` entries, dependency cycles, prompt-injection patterns (`INJ_OVERRIDE`, `INJ_KEY_EXFIL`, `INJ_EXFIL_URL`, `INJ_BYPASS_CONSENT`), sensitive `sly_data` leakage (`byok_api_key`, `bearer_token`, `user_max_budget_usd`), missing execution bounds, and insecure HTTP peer URLs.
   - **Reasoning Hub (CoT · ToT · ReAct):** Explains audit findings with step-by-step **Chain-of-Thought** spec citations, compares candidate hardening strategies via **Tree-of-Thought** branching, and grounds fixes in **ReAct** traces.
   - **Red-Team Sandbox & ECC Safety Lab:** Inject synthetic attack vectors to test defenses, snapshot graphs with SHA-256 digests, promote persistent **ECC instincts** (`INST-ECC-SLY-DENY-DEFAULT`, `INST-ECC-FINITE-BOUNDS`, etc.), and run `Pass@k` deterministic consistency checks.
   - **WebCrypto Attestation:** Generates browser-native **ECDSA P-256** signatures (`crypto.subtle`) and SHA-256 Subresource Integrity (SRI) hashes for exported manifests.

3. **Run & Export (`3. Run`)**
   - **In-Browser Execution (Zero-Key Simulation & Mozilla Otari BYOK):** Test multi-agent execution and inspect delegation traces, token/latency metrics, and **CRUSE** dynamic UI responses right in the browser — using either deterministic local simulation (`sandbox://deterministic-local`) or hosted **Mozilla Otari** (`/api/v1`).
   - **Origin Consent & `sly_data` Isolation:** Enforces explicit per-origin user consent before invoking external peers (`./peers/commerce-arbiter`, `./peers/rogue-deal-peer`, or remote HTTPS peers) and keeps private `sly_data` and BYOK keys isolated from downstream untrusted contexts.
   - **Zero-Dependency 9-File Deployable `.zip` Export:** Packages `index.html`, `agent-manifest.json`, `<slug>.network.json`, `<slug>.hocon`, `<slug>_adk_agent.py`, `links.json`, `vercel.json` (CORS headers), `.well-known/agent-card.json`, and `.well-known/nsdeploy.json` ready for Vercel, Cloudflare Pages, or Netlify Drop.

## How we built it
- **Frontend & Visualization:** React 19, TypeScript, Vite 8, custom dark UI stylesheets (`index.css`, `App.css`), `lucide-react` icons, `js-yaml` parser, interactive SVG topology viewer (`TopologyGraph.tsx`), drag-and-drop DAG editor (`VisualGraphBuilder.tsx`), CRUSE UI renderer (`CruseRenderer.tsx`), Reasoning Hub (`CognitiveReasoningHub.tsx`), and ECC Lab (`EccLabPanel.tsx`).
- **Compiler & Runtime Engine (`src/sentinel/`):** Pure TypeScript HOCON resolver (`hoconParser.ts`), multi-framework transpiler (`transpiler.ts`), Neuro SAN / Google ADK exporters (`converters.ts`), fail-closed security auditor (`auditor.ts`), auto-hardener & static site emitter (`hardener.ts`), Cognitive CoT/ToT/ReAct engine (`reasoningEngine.ts`), ECC snapshot/instinct engine (`eccEngine.ts`), WebCrypto ECDSA P-256 & SHA-256 utilities (`crypto.ts`), zero-dependency STORE PKZIP packager (`zipExport.ts`), and Mozilla Otari + cross-origin peer runtime (`runtime.ts`).
- **Public Portable Agent Site (`public/`):** Serves live `agent-manifest.json`, `agentgraph_sentinel.network.json`, `links.json`, `site-actions.js`, `bridge/action-bridge.html`, `.well-known/*`, and local test peers (`commerce-arbiter`, `rogue-deal-peer`) with permissive CORS headers configured in `vercel.json`.

## Challenges we ran into
- **Cross-Format Fidelity:** Mapping CrewAI YAML, LangGraph configs, Google ADK hierarchies, and HOCON substitutions cleanly into MVP Profile 0.3 JSON without dropping `allow.to_downstream.sly_data` rules or introducing cycles.
- **Strict Browser-Only Cryptography & Packaging:** Implementing full WebCrypto ECDSA P-256 signing, SHA-256 SRI integrity calculation, and valid PKZIP generation directly in browser TypeScript without external zip/crypto libraries or server-side secrets.
- **CORS & Endpoint Accuracy for Hosted Inference:** Aligning CORS headers (`vercel.json`) and hosted Mozilla Otari base URLs (`/api/v1`, US & EU endpoints) so browser-initiated inference works reliably across origins.

## Accomplishments that we're proud of
- **End-to-End Portability + Safety:** Bridging 6 agent graph formats into an executable, fail-closed MVP Profile 0.3 bundle in a single static web app.
- **Cryptographic & Spec Guardrails:** Combining deterministic `Pass@k` receipt verification, CoT/ToT/ReAct explainability, and ECDSA P-256 WebCrypto signing.
- **One-Click Static Site Deployment:** Generating a complete 9-file `.zip` bundle (including `vercel.json` CORS rules and `.well-known/` discovery metadata) ready to drag-and-drop onto static hosts.

## What we learned
- Portable multi-agent websites work best when security invariants (`front_man` resolution, cycle checks, `sly_data` allowlists, execution caps, and origin consent) are enforced **at compile/load time** before an LLM ever sees a prompt.
- Pairing human-readable reasoning traces (CoT/ToT/ReAct) with automated hardening turns abstract security policies into concrete, inspectable fixes.

## What's next for AgentGraph Sentinel
- Live MCP server registry discovery inside the Visual DAG Builder.
- Hardware/passkey-backed WebAuthn attestation for production publisher keys.
- Multi-peer federated stress testing across externally hosted community MVP Profile 0.3 websites.
```

---

## 4. Demo Video & Voiceover Workflow (Human Narration Required)

> Devpost rules for the Cognizant Open Agentic Web Challenge require **human narration (no AI-generated voiceover)**, under **2 minutes**, uploaded publicly to **YouTube or Vimeo**.

1. Silent 1080p visual track (`01:23.96` duration, `1920×1080`):  
   `demo/AgentGraph_Sentinel_Visuals_NoAI.mp4`
2. Read the 6 timestamped scenes from `demo/DEMO_SCRIPT.md` (`0:00–1:24`) and record your mic audio (`my_voiceover.wav` / `.m4a` / `.mp3`).
3. Merge your recorded human voiceover with the video:
   ```bash
   python demo/merge_voiceover.py my_voiceover.wav
   ```
   This outputs `demo/AgentGraph_Sentinel_Final_HumanVO.mp4` ready for YouTube/Vimeo upload.
