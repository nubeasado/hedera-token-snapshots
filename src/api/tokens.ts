import { getTokenInfo } from './client';

export interface TokenMetadata {
  id: string;
  symbol: string;
  name: string;
  decimals: number;
  icon: string;
  priceUsd: number;
  isScam?: boolean;
}

// In-memory cache for resolved token metadata to avoid redundant Mirror Node calls
const tokenCache: Map<string, TokenMetadata> = new Map();

// Known scam or spam tokens to be filtered from all tables and visualizers
export const BLACKLISTED_TOKENS = new Set([
  '0.0.7263052' // Identified scam token
]);

/**
 * Resolves metadata for a set of token IDs using a multi-tier hierarchy:
 * 1. Manual Overrides (from known registry)
 * 2. SaucerSwap (for pricing, icons, and common names)
 * 3. Mirror Node (for on-chain symbol and decimals truth)
 */
export async function resolveTokenMetadata(
  tokenIds: string[], 
  saucerTokens: any[] = [], 
  known: any = {}
): Promise<Record<string, TokenMetadata>> {
  const result: Record<string, TokenMetadata> = {};
  const missingFromCache: string[] = [];

  // 1. Initial pass: Check cache and map SaucerSwap data
  const saucerMap: Record<string, any> = {};
  saucerTokens.forEach(t => { saucerMap[t.id] = t; });

  for (const id of tokenIds) {
    if (tokenCache.has(id)) {
      result[id] = tokenCache.get(id)!;
      continue;
    }

    // Prepare a base object
    const saucerInfo = saucerMap[id];
    const knownInfo = known[id];

    // Tier 1 & 2: Use SaucerSwap/Known as a baseline
    const baseMetadata: TokenMetadata = {
      id,
      symbol: saucerInfo?.symbol || id,
      name: knownInfo?.name || saucerInfo?.name || id,
      decimals: saucerInfo?.decimals || 0,
      icon: saucerInfo?.icon || '',
      priceUsd: saucerInfo?.priceUsd || 0,
      isScam: BLACKLISTED_TOKENS.has(id)
    };

    // If it's a known non-LP token in SaucerSwap, we trust its decimals/symbol
    if (saucerInfo) {
      tokenCache.set(id, baseMetadata);
      result[id] = baseMetadata;
    } else {
      // It's missing from SaucerSwap (e.g. an LP token or new asset)
      missingFromCache.push(id);
      result[id] = baseMetadata; // Temporary placeholder
    }
  }

  // 2. Fetch missing tokens from Mirror Node
  if (missingFromCache.length > 0) {
    await Promise.all(missingFromCache.map(async (id) => {
      try {
        const mirrorInfo = await getTokenInfo(id);
        if (mirrorInfo) {
          const metadata: TokenMetadata = {
            id,
            // Mirror Node is the source of truth for Symbol and Decimals
            symbol: mirrorInfo.symbol || id,
            name: result[id].name === id ? (mirrorInfo.name || id) : result[id].name,
            decimals: parseInt(mirrorInfo.decimals || '0'),
            icon: result[id].icon, // Keep SaucerSwap icon if it somehow existed
            priceUsd: result[id].priceUsd,
            isScam: BLACKLISTED_TOKENS.has(id)
          };
          tokenCache.set(id, metadata);
          result[id] = metadata;
        }
      } catch (err) {
        console.error(`Failed to fetch mirror metadata for token ${id}:`, err);
      }
    }));
  }

  return result;
}

/**
 * Convenience helper to get a single token's metadata
 */
export async function getSingleTokenMetadata(tokenId: string, saucerTokens: any[] = [], known: any = {}): Promise<TokenMetadata> {
  const map = await resolveTokenMetadata([tokenId], saucerTokens, known);
  return map[tokenId];
}
