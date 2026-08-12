import { getTransactions, getKnownAccounts, getSaucerTokens } from '../api/client';
import { formatNumber, formatUsd, timeAgo, formatTokenAmount } from '../components/formatters';

export async function renderWhales(): Promise<string> {
  // Single unfiltered call captures both HBAR and token whale transfers
  const [txResult, known, saucerTokens] = await Promise.all([
    getTransactions({ limit: '200', order: 'desc' }),
    getKnownAccounts(),
    getSaucerTokens().catch(() => []),
  ]);

  const priceMap: Record<string, any> = {};
  for (const t of saucerTokens) priceMap[t.id] = t;
  const hbarPrice = priceMap['0.0.1456986']?.priceUsd || 0;

  const HBAR_THRESHOLD = 100000; // 100K HBAR
  const USD_THRESHOLD = 5000;    // $5K for tokens
  const USDC_THRESHOLD = 10000;  // 10K USDC

  const allTxs = txResult.transactions || [];
  
  // Filter for whale transactions
  const whales: any[] = [];

  for (const tx of allTxs) {
    const fromId = tx.transaction_id?.split('-')[0] || '—';
    
    // Check HBAR transfers
    const hbarTransfers = (tx.transfers || []).filter((t: any) => 
      t.account !== '0.0.802' && t.account !== '0.0.98' && t.amount > 0
    );
    const totalHbar = hbarTransfers.reduce((sum: number, t: any) => sum + t.amount, 0) / 1e8;
    const hbarUsd = totalHbar * hbarPrice;

    if (totalHbar >= HBAR_THRESHOLD) {
      const receivers = hbarTransfers.map((t: any) => t.account);
      whales.push({
        tx,
        type: 'HBAR',
        from: fromId,
        to: receivers,
        amount: totalHbar,
        symbol: 'HBAR',
        icon: null,
        usdValue: hbarUsd,
        timestamp: tx.consensus_timestamp,
      });
    }

    // Check token transfers
    for (const tt of (tx.token_transfers || [])) {
      if (tt.amount <= 0) continue;
      const info = priceMap[tt.token_id];
      if (!info) continue;
      
      const amount = formatTokenAmount(tt.amount, info.decimals);
      const tokenUsd = amount * info.priceUsd;

      // Check thresholds
      const isWhale = (tt.token_id === '0.0.456858' && amount >= USDC_THRESHOLD) || 
                      (tt.token_id === '0.0.1055459' && amount >= USDC_THRESHOLD) ||
                      (tokenUsd >= USD_THRESHOLD && tt.token_id !== '0.0.1062664');

      if (isWhale) {
        whales.push({
          tx,
          type: 'TOKEN',
          from: fromId,
          to: [tt.account],
          amount,
          symbol: info.symbol,
          icon: info.icon,
          usdValue: tokenUsd,
          timestamp: tx.consensus_timestamp,
        });
      }
    }
  }

  // Sort by USD value
  whales.sort((a, b) => b.usdValue - a.usdValue);

  // Stats
  const totalWhaleVolume = whales.reduce((sum, w) => sum + w.usdValue, 0);
  const hbarWhales = whales.filter(w => w.type === 'HBAR').length;
  const tokenWhales = whales.filter(w => w.type === 'TOKEN').length;

  return `
    <h1 class="page-title"><span class="icon" style="background: linear-gradient(135deg, rgba(248,113,113,0.15), rgba(251,191,36,0.15));"><svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--accent-red)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12c2-4 6-8 10-8s8 4 10 8"/><path d="M2 12c2 4 6 8 10 8s8-4 10-8"/><circle cx="12" cy="12" r="2"/></svg></span>Whale <span class="accent">Tracker</span></h1>
    <p class="page-subtitle">Large transfers detected on the Hedera network — HBAR ≥${formatNumber(HBAR_THRESHOLD, 0)}, USDC ≥${formatNumber(USDC_THRESHOLD, 0)}, other tokens ≥${formatUsd(USD_THRESHOLD)}</p>

    <!-- Stats -->
    <div class="stats-grid">
      <div class="card">
        <div class="card-title">Whale Movements Detected</div>
        <div class="card-value">${whales.length}</div>
        <div style="color: var(--text-muted); font-size: 12px; margin-top: 4px;">from last 100 transactions</div>
      </div>
      <div class="card">
        <div class="card-title">Total Whale Volume</div>
        <div class="card-value">${formatUsd(totalWhaleVolume)}</div>
      </div>
      <div class="card">
        <div class="card-title">HBAR Whales</div>
        <div class="card-value" style="color: var(--accent-cyan);">${hbarWhales}</div>
      </div>
      <div class="card">
        <div class="card-title">Token Whales</div>
        <div class="card-value" style="color: var(--accent-purple);">${tokenWhales}</div>
      </div>
    </div>

    <!-- Filter -->
    <div class="filter-bar">
      <div class="filter-group">
        <label>Token Filter</label>
        <select id="whale-token-filter" onchange="window.__filterWhales()">
          <option value="">All Tokens</option>
          <option value="HBAR">HBAR</option>
          ${[...new Set(whales.map(w => w.symbol))].filter(s => s !== 'HBAR').map(s => 
            `<option value="${s}">${s}</option>`
          ).join('')}
        </select>
      </div>
      <button class="btn btn-sm btn-refresh" onclick="window.__navigate('whales')">🔄 Refresh</button>
    </div>

    <!-- Whale Alerts -->
    ${whales.length === 0 ? `
      <div class="card empty-state">
        <div class="empty-icon" style="opacity: 0.3;"><svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12c2-4 6-8 10-8s8 4 10 8"/><path d="M2 12c2 4 6 8 10 8s8-4 10-8"/><circle cx="12" cy="12" r="2"/></svg></div>
        <p>No whale movements detected in recent transactions</p>
        <p style="color: var(--text-muted);">Try adjusting thresholds or refreshing</p>
      </div>
    ` : `
      <div class="card">
        <table class="data-table" id="whale-table">
          <thead>
            <tr>
              <th>Alert</th>
              <th>Token</th>
              <th>From</th>
              <th>To</th>
              <th class="text-right">Amount</th>
              <th class="text-right">USD Value</th>
              <th class="text-right">Time</th>
            </tr>
          </thead>
          <tbody>
            ${whales.map((w: any) => {
              const fromLabel = known[w.from];
              const toLabels = w.to.map((a: string) => ({ id: a, label: known[a] }));
              return `
                <tr class="whale-row" data-symbol="${w.symbol}">
                  <td><span class="badge badge-whale">WHALE</span></td>
                  <td class="flex-center">
                    ${w.icon ? `<img class="token-icon" src="${w.icon}" onerror="this.style.display='none'" />` : ''}
                    <span style="font-weight: 600;">${w.symbol}</span>
                  </td>
                  <td>
                    <span class="account-link" onclick="window.__navigate('account', '${w.from}')">
                      ${fromLabel ? fromLabel.name : w.from}
                    </span>
                    ${fromLabel ? `<div><span class="badge badge-${fromLabel.type}" style="font-size:10px;">${fromLabel.type}</span></div>` : ''}
                  </td>
                  <td>
                    ${toLabels.slice(0, 2).map((tl: any) => `
                      <span class="account-link" onclick="window.__navigate('account', '${tl.id}')">
                        ${tl.label ? tl.label.name : tl.id}
                      </span>
                      ${tl.label ? `<span class="badge badge-${tl.label.type}" style="font-size:10px; margin-left:4px;">${tl.label.type}</span>` : ''}
                    `).join('<br>')}
                  </td>
                  <td class="text-right" style="font-weight: 700; font-size: 14px;">
                    ${formatNumber(w.amount)} ${w.symbol === 'HBAR' ? 'ℏ' : w.symbol}
                  </td>
                  <td class="text-right" style="font-weight: 700; color: var(--accent-green); font-size: 14px;">
                    ${formatUsd(w.usdValue)}
                  </td>
                  <td class="text-right" style="color: var(--text-muted)">${timeAgo(w.timestamp)}</td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    `}
  `;
}

(window as any).__filterWhales = () => {
  const tokenFilter = (document.getElementById('whale-token-filter') as HTMLSelectElement)?.value || '';
  const rows = document.querySelectorAll('#whale-table tbody tr');
  rows.forEach((row: any) => {
    if (!tokenFilter) {
      row.style.display = '';
    } else {
      row.style.display = row.dataset.symbol === tokenFilter ? '' : 'none';
    }
  });
};
