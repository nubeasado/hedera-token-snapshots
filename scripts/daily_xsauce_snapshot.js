import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load environment variables from the root .env
dotenv.config({ path: path.join(__dirname, '..', '.env') });

const HGRAPH_KEY = process.env.HGRAPH_API_KEY;
const HGRAPH_BASE = 'https://mainnet.hedera.api.hgraph.io/v1/graphql';

if (!HGRAPH_KEY) {
  console.error('ERROR: HGRAPH_API_KEY is not defined in your .env file.');
  process.exit(1);
}

// Target folder for daily snapshots
const OUTPUT_DIR = path.join(__dirname, '..', 'xsauce_daily_snapshots');

const XSAUCE_TOKEN_NUMERIC = '1460200';
const DECIMALS = 6;

async function fetchPage(lastAccountId) {
  const query = `
    query GetXsauceHolders($lastAccountId: bigint!) {
      token_account(
        where: {
          token_id: { _eq: ${XSAUCE_TOKEN_NUMERIC} }
          balance: { _gt: 0 }
          account_id: { _gt: $lastAccountId }
        }
        order_by: { account_id: asc }
        limit: 1000
      ) {
        account_id
        balance
        modified_timestamp
      }
    }
  `;

  const response = await fetch(HGRAPH_BASE, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': HGRAPH_KEY
    },
    body: JSON.stringify({
      query,
      variables: { lastAccountId: lastAccountId.toString() }
    })
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Hgraph API Request failed: HTTP ${response.status} - ${errorText}`);
  }

  const result = await response.json();
  if (result.errors) {
    throw new Error(`GraphQL Errors: ${JSON.stringify(result.errors)}`);
  }

  return result.data?.token_account || [];
}

async function runSnapshot() {
  console.log(`[${new Date().toISOString()}] Starting daily xSAUCE snapshot...`);
  
  if (!fs.existsSync(OUTPUT_DIR)) {
    fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  }

  let allHolders = [];
  let lastAccountId = 0;
  let hasMore = true;
  let page = 1;

  const divisor = Math.pow(10, DECIMALS);

  while (hasMore) {
    console.log(`Fetching page ${page}...`);
    const pageData = await fetchPage(lastAccountId);

    if (pageData.length === 0) {
      hasMore = false;
      break;
    }

    for (const record of pageData) {
      const balance = Number(record.balance) / divisor;
      allHolders.push({
        account_id: `0.0.${record.account_id}`,
        balance: balance,
        modified_timestamp_ns: record.modified_timestamp
      });
      
      // Update our cursor to the numeric ID
      lastAccountId = Number(record.account_id);
    }

    if (pageData.length < 1000) {
      hasMore = false;
    } else {
      page++;
      // Sleep briefly between pages to respect Hgraph rate limits
      await new Promise(resolve => setTimeout(resolve, 50));
    }
  }

  const dateStr = new Date().toISOString().slice(0, 10);
  const outputFileName = `xsauce_holders_${dateStr}.json`;
  const outputPath = path.join(OUTPUT_DIR, outputFileName);

  fs.writeFileSync(outputPath, JSON.stringify(allHolders, null, 2));
  console.log(`[SUCCESS] Captured ${allHolders.length} active xSAUCE holders.`);
  console.log(`Saved snapshot to: ${outputPath}`);
}

function scheduleNextRun() {
  const now = new Date();
  
  // Calculate target date/time: tomorrow at a random hour and minute
  const target = new Date(now);
  target.setDate(target.getDate() + 1);
  target.setHours(Math.floor(Math.random() * 24));
  target.setMinutes(Math.floor(Math.random() * 60));
  target.setSeconds(0);
  target.setMilliseconds(0);
  
  const delayMs = target.getTime() - now.getTime();
  
  console.log(`[Scheduler] Next snapshot scheduled for: ${target.toString()}`);
  console.log(`(Running in ${(delayMs / 1000 / 60 / 60).toFixed(2)} hours)`);
  
  setTimeout(async () => {
    try {
      await runSnapshot();
    } catch (err) {
      console.error('[Scheduler] Error running snapshot:', err);
    }
    // Schedule the next one recursively
    scheduleNextRun();
  }, delayMs);
}

// Initial Immediate Run on startup, then schedules the daily randomized run
async function init() {
  try {
    await runSnapshot();
  } catch (err) {
    console.error('[Init] Failed initial snapshot run:', err);
  }
  scheduleNextRun();
}

init();
