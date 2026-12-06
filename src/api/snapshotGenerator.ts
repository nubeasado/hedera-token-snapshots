const MIRROR_BASE = 'https://mainnet.mirrornode.hedera.com';

const HOLDER_THRESHOLDS = [
  10000000, 5000000, 1000000, 500000, 250000, 100000, 50000,
  25000, 10000, 5000, 2500, 1000, 500, 100, 10, 1, 0.01
];

// Utility: abort-aware sleep for rate limits
const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });

// Shared rate limiter to stay well below Hedera public Mirror Node limits (~12 req/s max)
function createRateLimiter(minIntervalMs = 80) {
  let nextSlot = 0;
  return async (signal?: AbortSignal) => {
    const now = Date.now();
    const waitMs = Math.max(0, nextSlot - now);
    nextSlot = Math.max(now, nextSlot) + minIntervalMs;
    if (waitMs > 0) {
      await sleep(waitMs, signal);
    }
  };
}

async function fetchWithRetry(
  url: string,
  rateLimit: (signal?: AbortSignal) => Promise<void>,
  signal?: AbortSignal,
  retries = 5,
  backoff = 1000
): Promise<any> {
  for (let attempt = 1; attempt <= retries; attempt++) {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    try {
      await rateLimit(signal);
      const res = await fetch(url, { signal });
      if (res.status === 429) {
        const retryAfter = Number(res.headers.get('Retry-After'));
        const delay = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : backoff;
        console.warn(`[429] Rate limited. Retrying in ${delay}ms...`);
        await sleep(delay, signal);
        backoff *= 2;
        continue;
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}: ${await res.text()}`);
      }
      return await res.json();
    } catch (err: any) {
      if (err?.name === 'AbortError' || signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      if (attempt === retries) throw err;
      console.warn(`Error fetching ${url}: ${err.message}. Retrying...`);
      await sleep(backoff, signal);
      backoff *= 2;
    }
  }
}

export interface SnapshotData {
  token: { name: string; symbol: string; decimals: number; totalSupply: string };
  thresholds: number[];
  snapshots: { date: string; holders: Record<string, number>; balances: Record<string, number> }[];
}

const CACHE_PREFIX = 'hedera_snapshots_v1_';

function loadLocalCache(tokenId: string): SnapshotData | null {
  try {
    const raw = localStorage.getItem(`${CACHE_PREFIX}${tokenId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.token && Array.isArray(parsed?.snapshots) && parsed.snapshots.length > 0) {
      return parsed as SnapshotData;
    }
  } catch {
    // Ignore storage or JSON errors
  }
  return null;
}

function saveLocalCache(tokenId: string, data: SnapshotData) {
  try {
    localStorage.setItem(`${CACHE_PREFIX}${tokenId}`, JSON.stringify(data));
  } catch {
    // Ignore quota errors
  }
}

async function loadStaticBaseline(tokenId: string, signal?: AbortSignal): Promise<SnapshotData | null> {
  try {
    const res = await fetch(`/data/${encodeURIComponent(tokenId)}.json`, { signal });
    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) return null;
    const parsed = await res.json();
    if (parsed?.token && Array.isArray(parsed?.snapshots) && parsed.snapshots.length > 0) {
      return parsed as SnapshotData;
    }
  } catch (err: any) {
    if (err?.name === 'AbortError') throw err;
  }
  return null;
}

export async function generateSnapshots(
  tokenId: string,
  onProgress: (text: string, subtext: string) => void,
  signal?: AbortSignal
): Promise<SnapshotData> {
  const rateLimit = createRateLimiter(80);
  onProgress('Checking cached snapshots...', 'Looking for pre-computed data');

  // 0. Check localStorage and static /data/<tokenId>.json baseline
  const localCache = loadLocalCache(tokenId);
  const staticBaseline = await loadStaticBaseline(tokenId, signal);

  let baseline: SnapshotData | null = null;
  if (localCache && staticBaseline) {
    const localLast = localCache.snapshots[localCache.snapshots.length - 1].date;
    const staticLast = staticBaseline.snapshots[staticBaseline.snapshots.length - 1].date;
    baseline = localLast >= staticLast ? localCache : staticBaseline;
  } else {
    baseline = localCache || staticBaseline;
  }

  const now = new Date();
  const todayStr = now.toISOString().slice(0, 10);

  // If baseline already includes today's snapshot, return immediately!
  if (baseline) {
    const lastDate = baseline.snapshots[baseline.snapshots.length - 1].date;
    if (lastDate >= todayStr) {
      saveLocalCache(tokenId, baseline);
      return baseline;
    }
  }

  onProgress('Fetching token metadata...', 'Querying Mirror Node');

  // 1. Get Token Info
  const tokenData = await fetchWithRetry(`${MIRROR_BASE}/api/v1/tokens/${tokenId}`, rateLimit, signal);
  const decimals = parseInt(tokenData.decimals) || 0;
  const tokenInfo = {
    name: tokenData.name || baseline?.token.name || 'Unknown',
    symbol: tokenData.symbol || baseline?.token.symbol || '???',
    decimals,
    totalSupply: tokenData.total_supply || baseline?.token.totalSupply || '0'
  };

  const createdTimestamp = parseFloat(tokenData.created_timestamp || '0');
  if (createdTimestamp === 0) {
    throw new Error('Token creation time not found.');
  }

  // 2. Determine interval and dates based on token age
  const createdDate = new Date(createdTimestamp * 1000);

  const ageMs = now.getTime() - createdDate.getTime();
  const ageDays = ageMs / (1000 * 60 * 60 * 24);

  let interval: 'daily' | 'weekly' | 'monthly' = 'monthly';
  if (ageDays <= 30) {
    interval = 'daily';
  } else if (ageDays <= 180) {
    interval = 'weekly';
  }

  const advanceCursor = (d: Date) => {
    if (interval === 'monthly') {
      d.setUTCMonth(d.getUTCMonth() + 1);
    } else if (interval === 'weekly') {
      d.setUTCDate(d.getUTCDate() + 7);
    } else {
      d.setUTCDate(d.getUTCDate() + 1);
    }
  };

  const days: { date: string; timestampSec: string }[] = [];
  const cursor = new Date(baseline ? `${baseline.snapshots[baseline.snapshots.length - 1].date}T00:00:00Z` : createdDate);
  cursor.setUTCHours(0, 0, 0, 0);

  // If starting from a baseline, advance past its last date; otherwise advance past creation if midnight was earlier
  if (baseline || cursor < createdDate) {
    advanceCursor(cursor);
  }

  // Step forwards up to now
  while (cursor <= now) {
    days.push({
      date: cursor.toISOString().slice(0, 10),
      timestampSec: (cursor.getTime() / 1000).toFixed(9)
    });
    advanceCursor(cursor);
  }

  // Always append a current 'now' snapshot if the last one isn't today
  const lastPushed = days.length > 0
    ? days[days.length - 1].date
    : baseline?.snapshots[baseline.snapshots.length - 1].date || '';
  if (lastPushed !== todayStr) {
    days.push({
      date: todayStr,
      timestampSec: (now.getTime() / 1000).toFixed(9)
    });
  }

  if (days.length === 0) {
    if (baseline) {
      saveLocalCache(tokenId, baseline);
      return baseline;
    }
    throw new Error('No dates generated for snapshot.');
  }

  const snapshots: { date: string; holders: Record<string, number>; balances: Record<string, number> }[] = new Array(days.length);
  const divisor = Math.pow(10, decimals);
  const CONCURRENCY = 4;

  let nextIndex = 0;
  let completedCount = 0;

  const processDay = async (mIndex: number) => {
    const day = days[mIndex];
    onProgress(
      `Analyzing ${day.date}`,
      `Completed ${completedCount} of ${days.length} snapshots`
    );

    // Filter out zero-balance associated accounts server-side
    let nextLink: string | null = `/api/v1/tokens/${tokenId}/balances?timestamp=${day.timestampSec}&account.balance=gt:0&limit=100`;
    let pageCount = 0;

    // Create zeroed maps
    const holders: Record<string, number> = {};
    const balances: Record<string, number> = {};
    HOLDER_THRESHOLDS.forEach(t => {
      holders[t.toString()] = 0;
      balances[t.toString()] = 0;
    });

    while (nextLink) {
      if (signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      if (pageCount % 10 === 0 && pageCount > 0) {
        onProgress(
          `Analyzing ${day.date}`,
          `Completed ${completedCount} of ${days.length} snapshots (Page ${pageCount})`
        );
      }

      const url = `${MIRROR_BASE}${nextLink}`;
      const data = await fetchWithRetry(url, rateLimit, signal);

      const pageBalances = data.balances || [];
      if (pageBalances.length === 0 && pageCount === 0) {
        break; // No balances for this timestamp
      }

      for (const b of pageBalances) {
        const rawBal = Number(b.balance);
        if (rawBal <= 0) continue;

        const realBal = rawBal / divisor;

        // Iterate through thresholds to increment counters
        for (const t of HOLDER_THRESHOLDS) {
          if (realBal >= t) {
            holders[t.toString()] += 1;
            balances[t.toString()] += realBal;
          }
        }
      }

      pageCount++;
      nextLink = data.links?.next || null;
    }

    snapshots[mIndex] = {
      date: day.date,
      holders,
      balances
    };
    completedCount++;
    onProgress(
      `Analyzing ${day.date}`,
      `Completed ${completedCount} of ${days.length} snapshots`
    );
  };

  // 3. Process days with bounded concurrency
  const workers = Array.from({ length: Math.min(CONCURRENCY, days.length) }, async () => {
    while (true) {
      if (signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      const current = nextIndex++;
      if (current >= days.length) break;
      await processDay(current);
    }
  });

  await Promise.all(workers);

  const mergedSnapshots = baseline
    ? [...baseline.snapshots, ...snapshots]
    : snapshots;

  const result: SnapshotData = {
    token: tokenInfo,
    thresholds: HOLDER_THRESHOLDS,
    snapshots: mergedSnapshots
  };

  saveLocalCache(tokenId, result);
  return result;
}
