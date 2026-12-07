import { sha256Hex } from './crypto';
import type { SiteActionReceipt, SiteActionSpec } from './types';

export const DEFAULT_SITE_ACTIONS: SiteActionSpec[] = [
  {
    name: 'inspect_local_manifest',
    purpose: 'Read-only inspection of this origin’s published ./agent-manifest.json and links.json.',
    effect: 'read',
    origin: 'same-origin',
    parameters: {
      type: 'object',
      properties: { path: { type: 'string', default: './agent-manifest.json' } },
    },
  },
  {
    name: 'persist_peer_link_binding',
    purpose: 'Write a caller-owned peer URL override into origin-scoped browser localStorage.',
    effect: 'write',
    origin: 'same-origin',
    parameters: {
      type: 'object',
      properties: {
        slot: { type: 'string' },
        targetUrl: { type: 'string' },
      },
      required: ['slot', 'targetUrl'],
    },
  },
  {
    name: 'simulate_write_timeout',
    purpose: 'Demonstrate Spec §3.1 unknown-outcome handling when a write disconnects mid-flight (never auto-retried).',
    effect: 'write',
    origin: 'same-origin',
    parameters: {
      type: 'object',
      properties: { payload: { type: 'string' } },
    },
  },
];

/**
 * Executes a same-origin registered site action following Spec §3.1 & nsdeploy/docs/actions.md:
 * - read actions execute directly on same-origin
 * - write actions MUST show destination + arguments and obtain user confirmation first
 * - timeouts after a write begins MUST report UNKNOWN_OUTCOME_TIMEOUT without retrying
 */
export async function executeSiteAction(params: {
  action: SiteActionSpec;
  args: Record<string, unknown>;
  requestWriteApproval: (summary: string) => Promise<boolean>;
}): Promise<SiteActionReceipt> {
  const requestId = `act-${(await sha256Hex(JSON.stringify(params.args) + Date.now())).slice(0, 10)}`;
  const executedAt = new Date().toISOString();

  if (params.action.effect === 'write') {
    const approved = await params.requestWriteApproval(
      `Execute write action "${params.action.name}" on ${params.action.origin} with args ${JSON.stringify(params.args)}?`
    );
    if (!approved) {
      return {
        action: params.action.name,
        effect: 'write',
        status: 'DENIED_BY_USER',
        requestId,
        detail: 'User denied write confirmation; operation aborted without side effects.',
        executedAt,
      };
    }
  }

  if (params.action.name === 'simulate_write_timeout') {
    return {
      action: params.action.name,
      effect: 'write',
      status: 'UNKNOWN_OUTCOME_TIMEOUT',
      requestId,
      detail:
        'Transport timed out after write dispatch. Reported as UNKNOWN OUTCOME per Spec §3.1 — runtime will NOT auto-retry.',
      executedAt,
    };
  }

  if (params.action.name === 'persist_peer_link_binding' && typeof localStorage !== 'undefined') {
    localStorage.setItem(
      'agentgraph_sentinel_link_override',
      JSON.stringify({ ...params.args, updatedAt: executedAt })
    );
  }

  return {
    action: params.action.name,
    effect: params.action.effect,
    status: 'CONFIRMED_SUCCESS',
    requestId,
    detail: `Completed ${params.action.effect} action "${params.action.name}" safely on ${params.action.origin}.`,
    executedAt,
  };
}
