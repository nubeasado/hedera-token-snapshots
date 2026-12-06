import fs from 'node:fs';
import path from 'node:path';

const MIRROR_BASE = 'https://mainnet.mirrornode.hedera.com';
const TOKEN_ID = process.argv[2] || '0.0.731861';
const FILE_PATH = path.resolve(process.cwd(), 'public', 'data', `${TOKEN_ID}.json`);

const HOLDER_THRESHOLDS = [
  10000000, 5000000, 1000000, 500000, 250000, 100000, 50000,
  25000, 10000, 5000, 2500, 1000, 500, 100, 10, 1, 0.01
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function createRateLimiter(minIntervalMs = 80) {
  let nextSlot = 0;
  return async () => {
    const now = Date.now();
    const waitMs = Math.max(0, nextSlot - now);
    nextSlot = Math.max(now, nextSlot) + minIntervalMs;
    if (waitMs > 0) await sleep(waitMs);
  };
}

const rateLimit = createRateLimiter(80);

async function fetchWithRetry(url, retries = 5, backoff = 1000) {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      await rateLimit();
      const res = await fetch(url);
      if (res.status === 429) {
        const retryAfter = Number(res.headers.get('Retry-After'));
        const delay = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : backoff;
        console.warn(`[429] Rate limited. Retrying in ${delay}ms...`);
        await sleep(delay);
        backoff *= 2;
        continue;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);
      return await res.json();
    } catch (err) {
      if (attempt === retries) throw err;
      console.warn(`Error fetching ${url}: ${err.message}. Retrying...`);
      await sleep(backoff);
      backoff *= 2;
    }
  }
}

async function main() {
  const existing = JSON.parse(fs.readFileSync(FILE_PATH, 'utf8'));
  const lastDateStr = existing.snapshots[existing.snapshots.length - 1].date;
  const decimals = existing.token.decimals;
  const divisor = Math.pow(10, decimals);

  const now = new Date();
  const todayStr = now.toISOString().slice(0, 10);

  if (lastDateStr >= todayStr) {
    console.log(`${TOKEN_ID}.json is already up to date (${lastDateStr}).`);
    return;
  }

  const days = [];
  const cursor = new Date(`${lastDateStr}T00:00:00Z`);
  cursor.setUTCMonth(cursor.getUTCMonth() + 1);

  while (cursor <= now) {
    days.push({
      date: cursor.toISOString().slice(0, 10),
      timestampSec: (cursor.getTime() / 1000).toFixed(9)
    });
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }

  const lastPushed = days.length > 0 ? days[days.length - 1].date : lastDateStr;
  if (lastPushed !== todayStr) {
    days.push({
      date: todayStr,
      timestampSec: (now.getTime() / 1000).toFixed(9)
    });
  }

  console.log(`Updating ${TOKEN_ID}.json from ${lastDateStr} -> ${todayStr} (${days.length} snapshots)...`);

  const newSnapshots = new Array(days.length);
  let nextIndex = 0;

  const processDay = async (idx) => {
    const day = days[idx];
    let nextLink = `/api/v1/tokens/${TOKEN_ID}/balances?timestamp=${day.timestampSec}&account.balance=gt:0&limit=100`;
    let pageCount = 0;

    const holders = {};
    const balances = {};
    HOLDER_THRESHOLDS.forEach((t) => {
      holders[t.toString()] = 0;
      balances[t.toString()] = 0;
    });

    while (nextLink) {
      const data = await fetchWithRetry(`${MIRROR_BASE}${nextLink}`);
      const pageBalances = data.balances || [];
      if (pageBalances.length === 0 && pageCount === 0) break;

      for (const b of pageBalances) {
        const rawBal = Number(b.balance);
        if (rawBal <= 0) continue;
        const realBal = rawBal / divisor;
        for (const t of HOLDER_THRESHOLDS) {
          if (realBal >= t) {
            holders[t.toString()] += 1;
            balances[t.toString()] += realBal;
          }
        }
      }
      pageCount++;
      if (pageCount % 50 === 0) {
        console.log(`  [${day.date}] page ${pageCount}...`);
      }
      nextLink = data.links?.next || null;
    }

    newSnapshots[idx] = { date: day.date, holders, balances };
    console.log(`  ✓ Completed ${day.date} (${pageCount} pages, ${holders['0.01']} holders)`);
  };

  const workers = Array.from({ length: Math.min(4, days.length) }, async () => {
    while (true) {
      const current = nextIndex++;
      if (current >= days.length) break;
      await processDay(current);
    }
  });

  await Promise.all(workers);

  existing.snapshots.push(...newSnapshots);
  fs.writeFileSync(FILE_PATH, JSON.stringify(existing, null, 2));
  console.log(`Saved ${existing.snapshots.length} total snapshots to ${FILE_PATH}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
