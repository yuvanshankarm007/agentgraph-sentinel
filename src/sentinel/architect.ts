import type { AgentSpec, NetworkDefinition } from './types';

function slugify(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32) || 'agent';
}

const DOMAIN_CAPABILITIES: Array<{
  keywords: RegExp;
  agentName: string;
  description: string;
  instructions: string;
  mcpHint?: { url: string; tools: string[] };
  peerHint?: string;
}> = [
  {
    keywords: /\b(flight|airline|travel|trip|itinerary|booking|hotel)\b/i,
    agentName: 'travel_planner',
    description: 'Researches grounded itineraries, fares, and cancellation rules.',
    instructions: 'Verify schedules and cancellation penalties from grounded sources before recommending.',
    mcpHint: { url: 'https://travel-grounding.example/mcp', tools: ['search_routes', 'check_policies'] },
  },
  {
    keywords: /\b(medical|drug|clinical|patient|health|pharmacy|allergy|triage)\b/i,
    agentName: 'clinical_verifier',
    description: 'Audits drug interactions, allergies, and recall advisories without leaking PHI.',
    instructions: 'Cross-check active medications and allergy contraindications; never forward patient identifiers externally.',
    mcpHint: { url: 'https://clinical-safety.example/mcp', tools: ['check_interactions', 'lookup_recalls'] },
  },
  {
    keywords: /\b(price|shop|commerce|deal|warranty|buy|cart|arbiter|checkout|vendor)\b/i,
    agentName: 'commerce_auditor',
    description: 'Evaluates merchant trust, restocking fees, warranty coverage, and risk-adjusted TCO.',
    instructions: 'Audit fine-print return terms and consult peer commerce arbiters without sharing private budgets.',
    peerHint: './peers/commerce-arbiter/commerce_arbiter',
  },
  {
    keywords: /\b(security|audit|policy|compliance|license|cve|privacy|firewall|guard)\b/i,
    agentName: 'policy_sentinel',
    description: 'Validates schemas, license/compliance rules, and cross-origin privacy boundaries.',
    instructions: 'Enforce deny-by-default private context rules and verify HTTPS/CORS provenance.',
  },
  {
    keywords: /\b(search|research|doc|knowledge|rag|faq|support|ticket)\b/i,
    agentName: 'knowledge_retriever',
    description: 'Retrieves grounded answers with verbatim source citations.',
    instructions: 'Answer strictly from retrieved source passages and flag missing evidence explicitly.',
    mcpHint: { url: 'https://docs-grounding.example/mcp', tools: ['search_docs'] },
  },
];

const PRIVATE_FIELD_PATTERNS: Array<{ regex: RegExp; key: string; desc: string }> = [
  { regex: /\b(budget|price cap|max spend|ceiling)\b/i, key: 'user_max_budget_usd', desc: 'Private user spending ceiling' },
  { regex: /\b(patient|medical|health|mrn|phi)\b/i, key: 'patient_record_id', desc: 'Private clinical identifier' },
  { regex: /\b(email|phone|address|pii|ssn|identity)\b/i, key: 'user_pii_token', desc: 'Private user identity token' },
  { regex: /\b(key|credential|token|secret|auth)\b/i, key: 'byok_api_key', desc: 'Caller inference credential' },
];

/**
 * Synthesizes a valid, privacy-isolated MVP Profile 0.3 Neuro SAN network
 * from a natural-language prompt (zero API key required), with optional BYOK refinement.
 */
export function synthesizeNetworkFromPrompt(prompt: string): {
  networkName: string;
  brandName: string;
  network: NetworkDefinition;
  links: Record<string, string>;
} {
  const clean = prompt.trim();
  if (!clean) {
    throw new Error('Describe the agent network you want to generate.');
  }

  const words = clean
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2 && !/^(the|and|for|with|that|this|build|create|make|agent|agents|network)$/i.test(w))
    .slice(0, 3);

  const networkName = slugify(words.join('_') || 'custom_agent_network');
  const brandName = (words.length > 0 ? words : ['Custom', 'Agent'])
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');

  const matchedSpecs: AgentSpec[] = [];
  const links: Record<string, string> = {};

  for (const cap of DOMAIN_CAPABILITIES) {
    if (cap.keywords.test(clean)) {
      const tools: AgentSpec['tools'] = [];
      if (cap.mcpHint) tools.push(cap.mcpHint);
      if (cap.peerHint) {
        tools.push('commerce_arbiter');
        links.commerce_arbiter = cap.peerHint;
      }
      matchedSpecs.push({
        name: cap.agentName,
        function: {
          description: cap.description,
          parameters: {
            type: 'object',
            properties: {
              request: { type: 'string', description: `Sub-task for ${cap.agentName}` },
            },
            required: ['request'],
          },
        },
        instructions: cap.instructions,
        tools,
      });
    }
  }

  // Ensure at least 2 specialist workers for a rich multi-agent network
  if (matchedSpecs.length === 0) {
    matchedSpecs.push(
      {
        name: 'research_specialist',
        function: {
          description: `Gathers grounded facts for: ${clean.slice(0, 80)}`,
          parameters: {
            type: 'object',
            properties: { query: { type: 'string', description: 'Lookup query' } },
            required: ['query'],
          },
        },
        instructions: 'Retrieve verified facts only; never fabricate missing data.',
        tools: [],
      },
      {
        name: 'verification_reviewer',
        function: {
          description: 'Audits outputs against safety invariants and user constraints.',
          parameters: {
            type: 'object',
            properties: { draft: { type: 'string', description: 'Candidate response to verify' } },
            required: ['draft'],
          },
        },
        instructions: 'Verify consistency, safety boundaries, and clear formatting before returning.',
        tools: [],
      }
    );
  } else if (matchedSpecs.length === 1) {
    matchedSpecs.push({
      name: 'quality_verifier',
      function: {
        description: 'Cross-checks specialist findings against policy invariants.',
        parameters: {
          type: 'object',
          properties: { payload: { type: 'string', description: 'Data to verify' } },
          required: ['payload'],
        },
      },
      instructions: 'Verify evidence and enforce strict privacy boundaries before final output.',
      tools: [],
    });
  }

  // If prompt explicitly mentions a peer/partner/external site without triggering commerce_auditor
  if (/\b(peer|external site|partner|federated)\b/i.test(clean) && !links.commerce_arbiter) {
    links.commerce_arbiter = './peers/commerce-arbiter/commerce_arbiter';
    matchedSpecs[matchedSpecs.length - 1].tools = [
      ...(matchedSpecs[matchedSpecs.length - 1].tools ?? []),
      'commerce_arbiter',
    ];
  }

  const slyProps: Record<string, unknown> = {
    audit_session_id: { type: 'string', description: 'Non-secret trace correlation ID' },
  };
  for (const pf of PRIVATE_FIELD_PATTERNS) {
    if (pf.regex.test(clean)) {
      slyProps[pf.key] = { type: 'string', description: pf.desc };
    }
  }
  if (!('byok_api_key' in slyProps)) {
    slyProps.byok_api_key = { type: 'string', description: 'Caller inference credential (never forwarded)' };
  }

  const frontAgent: AgentSpec = {
    name: `${networkName}_coordinator`,
    function: {
      description: `Front coordinator for: ${clean.slice(0, 120)}`,
      parameters: {
        type: 'object',
        properties: {
          request: { type: 'string', description: 'Visitor task or question' },
        },
        required: ['request'],
      },
    },
    instructions: `Orchestrate ${matchedSpecs.map((s) => s.name).join(', ')} to fulfill "${clean}". Keep private sly_data fields isolated to the caller browser.`,
    tools: matchedSpecs.map((s) => s.name),
    allow: {
      to_downstream: {
        sly_data: ['audit_session_id'],
      },
    },
  };

  const sampleQueries = [
    clean.length > 90 ? `${clean.slice(0, 87)}…` : clean,
    `Verify privacy boundaries and run ${matchedSpecs[0].name}`,
  ];

  const network: NetworkDefinition = {
    metadata: {
      description: clean,
      sample_queries: sampleQueries,
      generated_by: 'AgentGraph Sentinel Architect',
    },
    llm_config: {
      model_name: 'alibaba/qwen3.8-flash',
      fallbacks: [{ model_name: 'gpt-4o-mini' }],
    },
    max_steps: 14,
    max_iterations: 6,
    max_execution_seconds: 35,
    max_attempts: 2,
    sly_data_schema: {
      type: 'object',
      properties: slyProps,
    },
    tools: [frontAgent, ...matchedSpecs],
  };

  return { networkName, brandName, network, links };
}
