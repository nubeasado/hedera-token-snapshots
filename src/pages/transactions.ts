import { getTransactions, getKnownAccounts, getSaucerTokens } from '../api/client';
import { groupTransactions, summarizeActivity, renderActivityRow } from '../components/activity';
import { resolveTokenMetadata } from '../api/tokens';


const TX_TYPES = [
  'Swap', 'Supply Liquidity V2', 'Withdraw Liquidity V2', 'Create Position V2', 'Close Position V2',
  'Transfer', 'CONTRACTCALL', 'TOKENMINT'
];

export async function renderTransactions(): Promise<string> {
  const [txResult, known, saucerTokens] = await Promise.all([
    getTransactions({ limit: '300', order: 'desc' }),

    getKnownAccounts(),
    getSaucerTokens().catch(() => []),
  ]);

  const groups = groupTransactions(txResult.transactions);

  // Resolve metadata for all involved tokens
  const activityTokenIds = new Set<string>();
  (txResult.transactions || []).forEach((tx: any) => {
    (tx.token_transfers || []).forEach((tt: any) => activityTokenIds.add(tt.token_id));
  });
  const priceMap = await resolveTokenMetadata(['0.0.1456986', ...Array.from(activityTokenIds)], saucerTokens, known);
  const isDateMode = localStorage.getItem('timeMode') === 'abs';

  return `
    <h1 class="page-title"><span class="icon" style="background: linear-gradient(135deg, rgba(167,139,250,0.15), rgba(139,92,246,0.15));"><svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--accent-purple)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2"/></svg></span>Transaction <span class="accent">Feed</span></h1>
    <p class="page-subtitle">Live network activity — atomicity enabled</p>

    <!-- Filters ... simplified for now ... -->
    <div class="filter-bar">
      <div class="filter-group">
        <label>Type</label>
        <select id="txf-type" onchange="window.__filterTxFeed()">
          <option value="">All Types</option>
          ${TX_TYPES.map(t => `<option value="${t}">${t}</option>`).join('')}
        </select>
      </div>
      <button class="btn btn-sm btn-refresh" onclick="window.__navigate('transactions')">🔄 Refresh</button>
    </div>

    <div class="card">
      <table class="data-table" id="tx-feed-table">
        <thead>
          <tr>
            <th style="width: 140px;">
              <button class="btn-clock" onclick="window.__toggleTime()" title="Toggle View">🕒</button>
              Time
            </th>
            <th>Type</th>
            <th>From</th>
            <th>To</th>
            <th>Amount</th>
            <th class="text-right">USD</th>
          </tr>
        </thead>
        <tbody>
          ${groups.slice(0, 50).map(g => {
            // Summary for the payer
            const payerId = g[0].transaction_id?.split('-')[0] || '';
            const summary = summarizeActivity(g, payerId, priceMap, known);
            return renderActivityRow(summary, known, isDateMode);
          }).join('')}

        </tbody>
      </table>
    </div>
  `;
}

// Filter function
(window as any).__filterTxFeed = () => {
  const typeFilter = (document.getElementById('txf-type') as HTMLSelectElement)?.value || '';
  const rows = document.querySelectorAll('#tx-feed-table tbody tr');
  rows.forEach((row: any) => {
    const typeBadge = row.querySelector('.badge')?.textContent?.trim() || '';
    row.style.display = (!typeFilter || typeBadge === typeFilter) ? '' : 'none';
  });
};
