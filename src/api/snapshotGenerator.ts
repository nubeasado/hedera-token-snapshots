const MIRROR_BASE = 'https://mainnet.mirrornode.hedera.com';

const HOLDER_THRESHOLDS = [
  10000000, 5000000, 1000000, 500000, 250000, 100000, 50000,
  25000, 10000, 5000, 2500, 1000, 500, 100, 10, 1, 0.01
];

// Utility: sleep for rate limits
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchWithRetry(url: string, retries = 5, backoff = 1000): Promise<any> {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url);
      if (res.status === 429) {
        console.warn(`[429] Rate limited. Retrying in ${backoff}ms...`);
        await sleep(backoff);
        backoff *= 2;
        continue;
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}: ${await res.text()}`);
      }
      return await res.json();
    } catch (err: any) {
      if (attempt === retries) throw err;
      console.warn(`Error fetching ${url}: ${err.message}. Retrying...`);
      await sleep(backoff);
      backoff *= 2;
    }
  }
}

export interface SnapshotData {
  token: { name: string; symbol: string; decimals: number; totalSupply: string };
  thresholds: number[];
  snapshots: { date: string; holders: Record<string, number>; balances: Record<string, number> }[];
}

export async function generateSnapshots(
  tokenId: string,
  onProgress: (text: string, subtext: string) => void
): Promise<SnapshotData> {
  
  onProgress('Fetching token metadata...', 'Querying Mirror Node');
  
  // 1. Get Token Info
  const tokenData = await fetchWithRetry(`${MIRROR_BASE}/api/v1/tokens/${tokenId}`);
  const decimals = parseInt(tokenData.decimals) || 0;
  const tokenInfo = {
    name: tokenData.name || 'Unknown',
    symbol: tokenData.symbol || '???',
    decimals,
    totalSupply: tokenData.total_supply || '0'
  };

  const createdTimestamp = parseFloat(tokenData.created_timestamp || '0');
  if (createdTimestamp === 0) {
    throw new Error('Token creation time not found.');
  }

  // 2. Determine interval and dates based on token age
  const createdDate = new Date(createdTimestamp * 1000);
  const now = new Date();
  
  const ageMs = now.getTime() - createdDate.getTime();
  const ageDays = ageMs / (1000 * 60 * 60 * 24);
  
  let interval: 'daily' | 'weekly' | 'monthly' = 'monthly';
  if (ageDays <= 30) {
    interval = 'daily';
  } else if (ageDays <= 180) {
    interval = 'weekly';
  }

  const days: { date: string; timestampSec: string }[] = [];
  const cursor = new Date(createdDate);
  cursor.setUTCHours(0, 0, 0, 0);

  // We want to ensure the last snapshot is basically 'now' or close to it
  // Step forwards from creation date
  while (cursor <= now) {
    days.push({
      date: cursor.toISOString().slice(0, 10),
      timestampSec: (cursor.getTime() / 1000).toFixed(9)
    });
    
    if (interval === 'monthly') {
      cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    } else if (interval === 'weekly') {
      cursor.setUTCDate(cursor.getUTCDate() + 7);
    } else {
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
  }

  // Always append a current 'now' snapshot if the last one isn't today
  const lastPushed = days.length > 0 ? days[days.length - 1].date : '';
  const todayStr = now.toISOString().slice(0, 10);
  if (lastPushed !== todayStr) {
    days.push({
      date: todayStr,
      timestampSec: (now.getTime() / 1000).toFixed(9)
    });
  }

  if (days.length === 0) {
    throw new Error('No dates generated for snapshot.');
  }

  const snapshots = [];

  // 3. Process each day
  for (let mIndex = 0; mIndex < days.length; mIndex++) {
    const day = days[mIndex];
    onProgress(`Analyzing ${day.date}`, `Snapshot ${mIndex + 1} of ${days.length}`);

    let nextLink = `/api/v1/tokens/${tokenId}/balances?timestamp=${day.timestampSec}&limit=100`;
    let pageCount = 0;
    
    // Create zeroed maps
    const holders: Record<string, number> = {};
    const balances: Record<string, number> = {};
    HOLDER_THRESHOLDS.forEach(t => {
      holders[t.toString()] = 0;
      balances[t.toString()] = 0;
    });

    const divisor = Math.pow(10, decimals);

    while (nextLink) {
      if (pageCount % 10 === 0 && pageCount > 0) {
        onProgress(`Analyzing ${day.date}`, `Snapshot ${mIndex + 1} of ${days.length} (Page ${pageCount})`);
      }
      
      const url = `${MIRROR_BASE}${nextLink}`;
      const data = await fetchWithRetry(url);
      
      const pageBalances = data.balances || [];
      if (pageBalances.length === 0 && pageCount === 0) {
        break; // No balances for this timestamp
      }

      for (const b of pageBalances) {
        const rawBal = Number(b.balance);
        if (rawBal === 0) continue; // Skip zero balances
        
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
      
      // Mirror node limits without API key are ~100 req/sec. Let's add a tiny delay to be safe.
      await sleep(10);
    }

    snapshots.push({
      date: day.date,
      holders,
      balances
    });
  }

  return {
    token: tokenInfo,
    thresholds: HOLDER_THRESHOLDS,
    snapshots
  };
}
