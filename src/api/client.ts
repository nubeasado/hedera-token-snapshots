const API_BASE = 'http://localhost:3001/api';

async function fetchJson(url: string, options?: RequestInit) {
  const res = await fetch(url, options);
  if (!res.ok) throw new Error(`API error: ${res.status}`);
  return res.json();
}

// --- Known Accounts ---
let knownAccountsCache: Record<string, { name: string; type: string }> | null = null;

export async function getKnownAccounts() {
  if (knownAccountsCache) return knownAccountsCache;
  knownAccountsCache = await fetchJson(`${API_BASE}/known-accounts`);
  return knownAccountsCache!;
}

export function getAccountLabel(accountId: string, known: Record<string, { name: string; type: string }>): { name: string; type: string } | null {
  return known[accountId] || null;
}

// --- Mirror Node ---
export async function getAccount(accountId: string) {
  return fetchJson(`${API_BASE}/mirror/accounts/${accountId}`);
}

export async function getMirrorNext(nextUrl: string) {
  const cleanUrl = nextUrl.startsWith('/api/v1/') ? nextUrl.replace('/api/v1/', '/') : nextUrl;
  return fetchJson(`${API_BASE}/mirror${cleanUrl}`);
}

export async function resolveNftMetadata(b64: string) {
  return fetchJson(`${API_BASE}/nft-metadata?b64=${encodeURIComponent(b64)}`);
}

export function getIpfsImageUrl(cid: string) {
  return `${API_BASE}/ipfs-image?cid=${encodeURIComponent(cid)}`;
}

export async function getAccountTokens(accountId: string, limit = 100) {
  return fetchJson(`${API_BASE}/mirror/accounts/${accountId}/tokens?limit=${limit}`);
}

export async function getAccountNfts(accountId: string, limit = 25) {
  return fetchJson(`${API_BASE}/mirror/accounts/${accountId}/nfts?limit=${limit}`);
}

export async function getTransactions(params: Record<string, string> = {}) {
  const query = new URLSearchParams(params).toString();
  return fetchJson(`${API_BASE}/mirror/transactions?${query}`);
}

export async function getTransactionById(txId: string) {
  return fetchJson(`${API_BASE}/mirror/transactions/${txId}`);
}

export async function getTokenInfo(tokenId: string) {
  return fetchJson(`${API_BASE}/mirror/tokens/${tokenId}`);
}

export async function getTokenBalances(tokenId: string, params: Record<string, string> = {}) {
  const query = new URLSearchParams(params).toString();
  return fetchJson(`${API_BASE}/mirror/tokens/${tokenId}/balances?${query}`);
}

export async function getTokenHolderCount(tokenId: string, minBalance: string) {
  return fetchJson(`${API_BASE}/mirror/tokens/${tokenId}/holders-count?minBalance=${minBalance}`);
}

export async function getNetworkSupply() {
  return fetchJson(`${API_BASE}/mirror/network/supply`);
}

export async function getContract(contractId: string) {
  return fetchJson(`${API_BASE}/mirror/contracts/${contractId}`);
}

export async function getTopHolders(tokenId: string, limit = 20) {
  return fetchJson(`${API_BASE}/top-holders/${tokenId}?limit=${limit}`);
}

// --- SaucerSwap ---
let saucerTokensCache: { data: any; expiry: number } | null = null;

export async function getSaucerTokens() {
  if (saucerTokensCache && Date.now() < saucerTokensCache.expiry) {
    return saucerTokensCache.data;
  }
  const data = await fetchJson(`${API_BASE}/saucer/tokens`);
  saucerTokensCache = { data, expiry: Date.now() + 60000 }; // 60s TTL
  return data;
}

export async function getSaucerTokensDaily() {
  return fetchJson(`${API_BASE}/saucer/tokens/daily`);
}

export async function getSaucerPoolsV1() {
  return fetchJson(`${API_BASE}/saucer/pools`);
}

export async function getSaucerPoolsV2() {
  return fetchJson(`${API_BASE}/saucer/v2/pools`);
}

export async function getSaucerTokenDetail(tokenId: string) {
  return fetchJson(`${API_BASE}/saucer/tokens/${tokenId}`);
}

export async function getSaucerTokenVolume(tokenId: string) {
  const now = Math.floor(Date.now() / 1000);
  const dayAgo = now - 86400;
  const data = await fetchJson(`${API_BASE}/saucer/tokens/${tokenId}/prices?interval=DAY&from=${dayAgo}&to=${now}`);
  return Array.isArray(data) && data.length > 0 ? data[0] : null;
}

export async function getSaucerAssociatedPools(tokenId: string) {
  return fetchJson(`${API_BASE}/saucer/tokens/${tokenId}/pools`);
}

// --- Bonzo ---
export async function getBonzoData() {
  return fetchJson(`${API_BASE}/bonzo`);
}

/**
 * Smart resolver to identify if an ID is an account, token, or contract.
 * Runs all checks in parallel for minimum latency (1 round-trip instead of up to 3).
 */
export async function identifyEntity(id: string): Promise<{ type: string; data: any }> {
  try {
    const [account, token, contract] = await Promise.all([
      getAccount(id).catch(() => null),
      getTokenInfo(id).catch(() => null),
      getContract(id).catch(() => null),
    ]);

    if (account && !account.deleted) return { type: 'account', data: account };
    if (token) return { type: 'token', data: token };
    if (contract) return { type: 'contract', data: contract };

    return { type: 'unknown', data: null };
  } catch (e) {
    return { type: 'unknown', data: null };
  }
}

// --- Hgraph GraphQL ---
export async function getHgraphHoldersCount(tokenId: string, minBalanceTinybars: string) {
  // Convert 0.0.XXXXXX to XXXXXX for Hgraph
  const numericId = tokenId.split('.').pop();
  
  const query = `
    query GetTokenHoldersCount($tokenId: bigint, $minBalance: bigint) {
      token_account_aggregate(
        where: {
          token_id: { _eq: $tokenId }, 
          balance: { _gt: $minBalance }
        }
      ) {
        aggregate {
          count
        }
      }
    }
  `;

  const variables = {
    tokenId: numericId,
    minBalance: minBalanceTinybars
  };

  const response = await fetch(`${API_BASE}/hgraph`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables })
  });

  if (!response.ok) throw new Error('Hgraph query failed');
  const result = await response.json();
  return result.data?.token_account_aggregate?.aggregate?.count || 0;
}

export async function getDashboardStats() {
  return fetchJson(`${API_BASE}/dashboard-stats`);
}

export async function getHbarPriceCached() {
  return fetchJson(`${API_BASE}/hbar-price`);
}

export async function getEcosystemMetricsCached() {
  return fetchJson(`${API_BASE}/ecosystem-metrics`);
}



export async function getWalletConnections(accountId: string, before?: string) {
  // Convert 0.0.X to BigInt numeric string for Hgraph
  const numericId = accountId.split('.').pop();
  
  // Conditionally add timestamp filter for pagination
  const timestampFilter = before ? `, consensus_timestamp: { _lt: ${before} }` : '';

  // STEP 1: Fetch distinct timestamps where the user was involved
  const tsHbarQuery = `
    query GetHbarTs($accountId: bigint!) {
      crypto_transfer(
        where: { 
          _or: [
            { entity_id: { _eq: $accountId } },
            { payer_account_id: { _eq: $accountId } }
          ]
          ${timestampFilter}
        }
        limit: 1000
        order_by: { consensus_timestamp: desc }
      ) {
        consensus_timestamp
      }
    }
  `;

  const tsTokenQuery = `
    query GetTokenTs($accountId: bigint!) {
      token_transfer(
        where: { 
          _or: [
            { account_id: { _eq: $accountId } },
            { payer_account_id: { _eq: $accountId } }
          ]
          ${timestampFilter}
        }
        limit: 1000
        order_by: { consensus_timestamp: desc }
      ) {
        consensus_timestamp
      }
    }
  `;

  const hgraphFetch = (query: string, vars: any) => fetch(`${API_BASE}/hgraph`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables: vars })
  }).then(res => res.json());

  const [tsHbarRes, tsTokenRes] = await Promise.all([
    hgraphFetch(tsHbarQuery, { accountId: Number(numericId) }),
    hgraphFetch(tsTokenQuery, { accountId: Number(numericId) })
  ]);

  if (tsHbarRes.errors) console.error('HBAR TS errors:', tsHbarRes.errors);
  if (tsTokenRes.errors) console.error('Token TS errors:', tsTokenRes.errors);

  const rawHbarTs = (tsHbarRes.data?.crypto_transfer || []).map((t: any) => t.consensus_timestamp);
  const rawTokenTs = (tsTokenRes.data?.token_transfer || []).map((t: any) => t.consensus_timestamp);

  // Combine and deduplicate
  const uniqueTimestamps = Array.from(new Set([...rawHbarTs, ...rawTokenTs]));

  // Sort descending and keep the latest 1000 across both (to respect original limits constraints)
  uniqueTimestamps.sort((a, b) => Number(BigInt(b) - BigInt(a)));
  const targetTimestamps = uniqueTimestamps.slice(0, 1000);

  if (targetTimestamps.length === 0) {
    return { hbarTransfers: [], tokenTransfers: [] };
  }

  // STEP 2: Fetch all rows for those exact timestamps
  const fullHbarQuery = `
    query GetFullHbar($ts: [bigint!]!) {
      crypto_transfer(
        where: { consensus_timestamp: { _in: $ts } }
      ) {
        consensus_timestamp
        entity_id
        amount
        payer_account_id
      }
    }
  `;

  const fullTokenQuery = `
    query GetFullToken($ts: [bigint!]!) {
      token_transfer(
        where: { consensus_timestamp: { _in: $ts } }
      ) {
        consensus_timestamp
        token_id
        account_id
        amount
        payer_account_id
        token {
          symbol
          name
          decimals
        }
      }
    }
  `;

  const [hbarRes, tokenRes] = await Promise.all([
    hgraphFetch(fullHbarQuery, { ts: targetTimestamps }),
    hgraphFetch(fullTokenQuery, { ts: targetTimestamps })
  ]);

  if (hbarRes.errors) console.error('HBAR search errors:', hbarRes.errors);
  if (tokenRes.errors) console.error('Token search errors:', tokenRes.errors);

  return {
    hbarTransfers: hbarRes.data?.crypto_transfer || [],
    tokenTransfers: tokenRes.data?.token_transfer || []
  };
}

// --- Helpers ---
export async function getSaucerTokenPrices(tokenId: string, interval: string, from: number, to: number) {
  const query = new URLSearchParams({ interval, from: from.toString(), to: to.toString() }).toString();
  return fetchJson(`${API_BASE}/saucer/tokens/${tokenId}/prices?${query}`);
}

export async function getHederaTvlHistory() {
  return fetchJson(`${API_BASE}/defi/tvl/hedera`);
}


