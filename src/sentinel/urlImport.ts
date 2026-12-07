import type { AgentManifest, SourceFormat } from './types';

export interface ImportedNetworkResult {
  networkName: string;
  brandName: string;
  sourceFormat: SourceFormat;
  sourceText: string;
  resolvedUrl: string;
}

/**
 * Converts GitHub blob URLs into raw.githubusercontent.com URLs automatically.
 */
export function normalizeImportUrl(raw: string): string {
  const trimmed = raw.trim();
  const ghBlob = trimmed.match(/^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\/([^/]+)\/(.+)$/);
  if (ghBlob) {
    const [, owner, repo, branch, filePath] = ghBlob;
    return `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${filePath}`;
  }
  return trimmed;
}

export function detectFormatFromText(text: string, urlPath: string): SourceFormat {
  const lowerUrl = urlPath.toLowerCase();
  if (lowerUrl.endsWith('.hocon')) return 'neuro-san-hocon';
  try {
    const parsed = JSON.parse(text) as Record<string, unknown>;
    if (Array.isArray(parsed.tools)) return 'resolved-json';
    if (Array.isArray(parsed.nodes) && Array.isArray(parsed.edges)) return 'langgraph';
    if (Array.isArray(parsed.agents)) return 'crewai';
    if (Array.isArray(parsed.tiers)) return 'productfind-swarm';
    if (Array.isArray(parsed.sub_agents)) return 'google-adk';
  } catch {
    if (/\bsub_agents\s*:/.test(text)) return 'google-adk';
    if (/\bagents\s*:/.test(text) && /\brole\s*:/.test(text)) return 'crewai';
    if (/\btools\s*=|\bcommondefs\s*\{/.test(text)) return 'neuro-san-hocon';
  }
  return 'neuro-san-hocon';
}

export async function importNetworkFromUrl(
  rawUrl: string,
  baseHref = typeof window !== 'undefined' ? window.location.href : 'http://localhost/'
): Promise<ImportedNetworkResult> {
  const normalized = normalizeImportUrl(rawUrl);
  const targetUrl = new URL(normalized, baseHref);

  const res = await fetch(targetUrl.href, { mode: 'cors', credentials: 'omit' });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${targetUrl.href}`);
  }
  const text = await res.text();

  // If URL points to an agent-manifest.json, follow networks[0].hocon
  try {
    const maybeJson = JSON.parse(text) as Partial<AgentManifest>;
    if (Array.isArray(maybeJson.networks) && maybeJson.networks[0]?.hocon) {
      const entry = maybeJson.networks[0];
      const netUrl = new URL(entry.hocon, targetUrl.href).href;
      const netRes = await fetch(netUrl, { mode: 'cors', credentials: 'omit' });
      if (!netRes.ok) {
        throw new Error(`HTTP ${netRes.status} fetching manifest network ${netUrl}`);
      }
      const netText = await netRes.text();
      return {
        networkName: entry.name || 'imported_network',
        brandName: maybeJson.brand || entry.name || 'Imported Network',
        sourceFormat: detectFormatFromText(netText, netUrl),
        sourceText: netText,
        resolvedUrl: netUrl,
      };
    }
  } catch {
    // Not JSON or not a manifest; handle directly below
  }

  const basename = targetUrl.pathname.split('/').pop() || 'imported_network';
  const cleanName = basename.replace(/\.(network\.json|json|hocon|ya?ml)$/i, '') || 'imported_network';

  return {
    networkName: cleanName,
    brandName: cleanName.replace(/[_-]+/g, ' '),
    sourceFormat: detectFormatFromText(text, targetUrl.pathname),
    sourceText: text,
    resolvedUrl: targetUrl.href,
  };
}

export interface ShareableState {
  networkName: string;
  brandName: string;
  sourceFormat: SourceFormat;
  sourceText: string;
}

export function encodeShareState(state: ShareableState): string {
  const json = JSON.stringify(state);
  const bytes = new TextEncoder().encode(json);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeShareState(hashToken: string): ShareableState | null {
  try {
    const b64 = hashToken.replace(/-/g, '+').replace(/_/g, '/');
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as Partial<ShareableState>;
    if (parsed.networkName && parsed.sourceFormat && typeof parsed.sourceText === 'string') {
      return {
        networkName: parsed.networkName,
        brandName: parsed.brandName || parsed.networkName,
        sourceFormat: parsed.sourceFormat,
        sourceText: parsed.sourceText,
      };
    }
    return null;
  } catch {
    return null;
  }
}
