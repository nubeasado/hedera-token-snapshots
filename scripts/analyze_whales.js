import fs from 'fs';

const knownRaw = JSON.parse(fs.readFileSync('./server/known-accounts.json', 'utf8'));
const knownAccounts = {};
for (const cat in knownRaw) {
  for (const acc in knownRaw[cat]) {
    knownAccounts[acc] = { category: cat, ...knownRaw[cat][acc] };
  }
}

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function analyzeToken(tokenId, symbol, decimals) {
  let nextLink = `/api/v1/tokens/${tokenId}/balances?limit=100`;
  const divisor = Math.pow(10, decimals);
  
  let knownWhaleBalance = 0;
  let unknownWhaleBalance = 0;
  let knownCount = 0;
  let unknownCount = 0;

  process.stdout.write(`Fetching ${symbol}...`);

  while (nextLink) {
    const res = await fetch(`https://mainnet.mirrornode.hedera.com${nextLink}`);
    if (res.status === 429) {
      await sleep(1000);
      continue;
    }
    const data = await res.json();
    
    for (const b of (data.balances || [])) {
      const realBal = Number(b.balance) / divisor;
      if (realBal >= 1000000) {
        if (knownAccounts[b.account]) {
          knownCount++;
          knownWhaleBalance += realBal;
        } else {
          unknownCount++;
          unknownWhaleBalance += realBal;
        }
      }
    }
    
    nextLink = data.links?.next || null;
    await sleep(20);
  }

  console.log(`\n=== ${symbol} Millionaires (>= 1M) ===`);
  console.log(`Total Millionaires Found: ${knownCount + unknownCount}`);
  console.log(`Known Contracts/LPs: ${knownCount} holding ${knownWhaleBalance.toLocaleString(undefined, {maximumFractionDigits:0})} ${symbol}`);
  console.log(`Unknown/Retail Wallets: ${unknownCount} holding ${unknownWhaleBalance.toLocaleString(undefined, {maximumFractionDigits:0})} ${symbol}`);
  console.log(`Percentage of Whale Wealth in Known Contracts: ${((knownWhaleBalance / (knownWhaleBalance + unknownWhaleBalance)) * 100).toFixed(1)}%\n`);
}

async function run() {
  await analyzeToken('0.0.731861', 'SAUCE', 6);
  await analyzeToken('0.0.1460200', 'xSAUCE', 6);
}
run();
