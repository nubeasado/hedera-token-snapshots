import { getSaucerTokens, getSaucerPoolsV2, getTransactions, getKnownAccounts, getDashboardStats, getHbarPriceCached, getHederaTvlHistory, getEcosystemMetricsCached } from '../api/client';
import Chart from 'chart.js/auto';
import { formatUsd, formatNumberExact, formatTokenAmount } from '../components/formatters';
import { groupTransactions, summarizeActivity, renderActivityRow } from '../components/activity';
import { resolveTokenMetadata, BLACKLISTED_TOKENS } from '../api/tokens';

let dashboardCache: { html: string; expiry: number } | null = null;
const DASHBOARD_CACHE_TTL = 65000; // 65 seconds — slightly above the 60s auto-refresh interval

export async function renderDashboard(): Promise<string> {
  const now = Date.now();
  if (dashboardCache && now < dashboardCache.expiry) {
    console.log('[Dashboard] Serving from frontend cache');
    return dashboardCache.html;
  }

  const [tokens, poolsV2, txResult, hbarData, known, dashboardStats, tvlData] = await Promise.all([
    getSaucerTokens(),
    getSaucerPoolsV2().catch(() => []),
    getTransactions({ limit: '200', order: 'desc' }),
    getHbarPriceCached().catch(() => ({ price: 0, change24h: 0, marketCap: 0 })),
    getKnownAccounts(),
    getDashboardStats().catch(() => ({ 
      activeAccounts: { current: 0, previous: 0 }, 
      txCount24h: { current: 0, previous: 0 }, 
      accountCreations24h: { current: 0, previous: 0 } 
    })),
    getHederaTvlHistory().catch(() => []),
  ]);

  const hbarPrice = hbarData.price || 0;
  const hbarChange = hbarData.change24h || 0;
  const marketCap = hbarData.marketCap || 0;

  // TVL Calculation
  let tvlCurrent = 0;
  let tvlChange = 0;
  if (Array.isArray(tvlData) && tvlData.length >= 2) {
    const latest = tvlData[tvlData.length - 1];
    const previous = tvlData[tvlData.length - 2];
    tvlCurrent = latest.tvl;
    tvlChange = previous.tvl > 0 ? ((latest.tvl - previous.tvl) / previous.tvl) * 100 : 0;
  }

  // Stats from pre-cached server data
  const { activeAccounts, txCount24h, accountCreations24h } = dashboardStats;

  const activeCurrent = activeAccounts.current;
  const activePrevious = activeAccounts.previous;
  const activeChange = activePrevious > 0 ? ((activeCurrent - activePrevious) / activePrevious) * 100 : 0;

  const txCurrent = txCount24h.current;
  const txPrevious = txCount24h.previous;
  const txChange = txPrevious > 0 ? ((txCurrent - txPrevious) / txPrevious) * 100 : 0;

  const creationCurrent = accountCreations24h.current;
  const creationPrevious = accountCreations24h.previous;
  const creationChange = creationPrevious > 0 ? ((creationCurrent - creationPrevious) / creationPrevious) * 100 : 0;

  // Resolve unified metadata for top tokens and recent activity
  const topTokenIds = tokens
    .filter((t: any) => t.id !== '0.0.1456986' && t.id !== '0.0.1062664' && !BLACKLISTED_TOKENS.has(t.id))
    .sort((a: any, b: any) => b.tvl - a.tvl)
    .slice(0, 10)
    .map((t: any) => t.id);
  const activityTokenIds = new Set<string>();
  (txResult.transactions || []).forEach((tx: any) => {
    (tx.token_transfers || []).forEach((tt: any) => activityTokenIds.add(tt.token_id));
  });
  const allInvolvedTokenIds = Array.from(new Set(['0.0.1456986', ...topTokenIds, ...Array.from(activityTokenIds)]));
  
  const priceMap = await resolveTokenMetadata(allInvolvedTokenIds, tokens, known);

  // Top Tokens List (using resolved metadata)
  const topTokens = topTokenIds.map((id: string) => priceMap[id]);

  const topPoolsV2 = poolsV2
    .map((p: any) => {
      const tvl = (p.tokenA?.priceUsd || 0) * formatTokenAmount(parseInt(p.amountA || '0'), p.tokenA?.decimals || 0)
                + (p.tokenB?.priceUsd || 0) * formatTokenAmount(parseInt(p.amountB || '0'), p.tokenB?.decimals || 0);
      return { ...p, tvl };
    })
    .sort((a: any, b: any) => b.tvl - a.tvl)
    .slice(0, 10);

  // Group and Process Activity
  const groups = groupTransactions(txResult.transactions);
  const isDateMode = localStorage.getItem('timeMode') === 'abs';

  // Building icons and trends
  const icons = {
    hbar: `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-dollar-sign-icon lucide-dollar-sign"><line x1="12" x2="12" y1="2" y2="22"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>`,
    users: `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-users-icon lucide-users"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><path d="M16 3.128a4 4 0 0 1 0 7.744"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><circle cx="9" cy="7" r="4"/></svg>`,
    newUser: `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-user-round-plus-icon lucide-user-round-plus"><path d="M2 21a8 8 0 0 1 13.292-6"/><circle cx="10" cy="8" r="5"/><path d="M19 16v6"/><path d="M22 19h-6"/></svg>`,
    activity: `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-activity-icon lucide-activity"><path d="M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2"/></svg>`,
    tvl: `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-waves-ladder-icon lucide-waves-ladder"><path d="M19 5a2 2 0 0 0-1.2 2v11"/><path d="M2 18c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 2.6 0 2.4 2 5 2 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1"/><path d="M7 13h10"/><path d="M7 9h10"/><path d="M9 5a2 2 0 0 0-1.2 2v11"/></svg>`
  };

  const html = `
    <div class="search-hero">
      <h1><span class="text-gradient">On-chain analytics</span> for the Hedera network</h1>
      <div class="hero-search">
        <span class="search-icon"><svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg></span>
        <input type="text" placeholder="Search account, token or contract ID (0.0.xxxxx)..." 
               onkeydown="if(event.key==='Enter') window.__searchSmart(this.value.trim())" />
      </div>
    </div>

    <!-- Network Stats -->
    <div class="stats-grid">
      <div class="card stat-hbar">
        <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 12px;">
          <div class="card-icon-box">${icons.hbar}</div>
          <div class="card-change ${hbarChange >= 0 ? 'positive' : 'negative'}">
            ${hbarChange >= 0 
              ? `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 7 13.5 15.5 8.5 10.5 2 17"/><polyline points="16 7 22 7 22 13"/></svg>`
              : `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 17 13.5 8.5 8.5 13.5 2 7"/><polyline points="16 17 22 17 22 11"/></svg>`
            }
            ${hbarChange >= 0 ? '+' : ''}${hbarChange.toFixed(1)}%
          </div>
        </div>
        <div class="card-value">${formatUsd(hbarPrice)}</div>
        <div class="card-title">HBAR Price</div>
        <div style="font-size: 11px; color: var(--text-muted); font-weight: 600; margin-top: 2px;">MCap: ${formatUsd(marketCap)}</div>
      </div>

      <div class="card stat-accounts">
        <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 12px;">
          <div class="card-icon-box">${icons.users}</div>
          <div class="card-change ${activeChange >= 0 ? 'positive' : 'negative'}">
            ${activeChange >= 0 
              ? `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 7 13.5 15.5 8.5 10.5 2 17"/><polyline points="16 7 22 7 22 13"/></svg>`
              : `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 17 13.5 8.5 8.5 13.5 2 7"/><polyline points="16 17 22 17 22 11"/></svg>`
            }
            ${activeChange >= 0 ? '+' : ''}${activeChange.toFixed(1)}%
          </div>
        </div>
        <div class="card-value">${formatNumberExact(activeCurrent)}</div>
        <div class="card-title">Active Accounts (24h)</div>
      </div>

      <div class="card stat-txns">
        <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 12px;">
          <div class="card-icon-box">${icons.activity}</div>
          <div class="card-change ${txChange >= 0 ? 'positive' : 'negative'}">
            ${txChange >= 0 
              ? `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 7 13.5 15.5 8.5 10.5 2 17"/><polyline points="16 7 22 7 22 13"/></svg>`
              : `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 17 13.5 8.5 8.5 13.5 2 7"/><polyline points="16 17 22 17 22 11"/></svg>`
            }
            ${txChange >= 0 ? '+' : ''}${txChange.toFixed(1)}%
          </div>
        </div>
        <div class="card-value">${formatNumberExact(txCurrent)}</div>
        <div class="card-title">Transactions (24h)</div>
      </div>

      <div class="card stat-tvl">
        <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 12px;">
          <div class="card-icon-box">${icons.tvl}</div>
          <div class="card-change ${tvlChange >= 0 ? 'positive' : 'negative'}">
            ${tvlChange >= 0 
              ? `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 7 13.5 15.5 8.5 10.5 2 17"/><polyline points="16 7 22 7 22 13"/></svg>`
              : `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 17 13.5 8.5 8.5 13.5 2 7"/><polyline points="16 17 22 17 22 11"/></svg>`
            }
            ${tvlChange >= 0 ? '+' : ''}${tvlChange.toFixed(1)}%
          </div>
        </div>
        <div class="card-value">${formatUsd(tvlCurrent)}</div>
        <div class="card-title">Total Value Locked (TVL)</div>
      </div>

      <div class="card stat-new">
        <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 12px;">
          <div class="card-icon-box">${icons.newUser}</div>
          <div class="card-change ${creationChange >= 0 ? 'positive' : 'negative'}">
            ${creationChange >= 0 
              ? `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 7 13.5 15.5 8.5 10.5 2 17"/><polyline points="16 7 22 7 22 13"/></svg>`
              : `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 17 13.5 8.5 8.5 13.5 2 7"/><polyline points="16 17 22 17 22 11"/></svg>`
            }
            ${creationChange >= 0 ? '+' : ''}${creationChange.toFixed(1)}%
          </div>
        </div>
        <div class="card-value">${formatNumberExact(creationCurrent)}</div>
        <div class="card-title">Accounts Created (24h)</div>
      </div>
    </div>

    <!-- Ecosystem Metrics & Recent Transactions Split -->
    <div class="grid-chart-activity">
      <!-- Network Usage Chart -->
      <div class="card section" style="margin-top: 0;">
        <div class="chart-header">
          <span class="card-title">Hedera Transactions</span>
          <div class="chart-toggles">
            <button class="toggle-btn active" onclick="window.__toggleChartRange('24h')">24h</button>
            <button class="toggle-btn" onclick="window.__toggleChartRange('7d')">7d</button>
          </div>
        </div>
        <div class="chart-wrapper">
          <canvas id="ecosystemChart"></canvas>
        </div>
      </div>

      <!-- Recent Transactions -->
      <div class="card section" style="margin-top: 0;">
        <div class="card-header">
          <span class="card-title">Recent Activity</span>
          <button class="btn btn-sm" onclick="window.__navigate('transactions')">View All →</button>
        </div>
        <table class="data-table">
          <thead>
            <tr>
              <th style="width: 140px;">
                <button class="btn-clock" onclick="window.__toggleTime()" title="Toggle View">🕒</button>
                Time
              </th>
              <th>Type</th>
              <th>From</th>
              <th>Amount</th>
              <th class="text-right">USD</th>
            </tr>
          </thead>
          <tbody>
            ${groups.slice(0, 10).map((g: any) => {
              const payerId = g[0].transaction_id?.split('-')[0] || '';
              const summary = summarizeActivity(g, payerId, priceMap, known);
              return renderActivityRow(summary, known, isDateMode, false);
            }).join('')}
          </tbody>
        </table>
      </div>
    </div>

    <div class="grid-2">
      <!-- Top Tokens -->
      <div class="card section">
        <div class="card-header">
          <span class="card-title">Top Tokens (SaucerSwap)</span>
          <button class="btn btn-sm" onclick="window.__navigate('tokens')">View All →</button>
        </div>
        <table class="data-table">
          <thead>
            <tr><th>Token</th><th class="text-right">Price</th></tr>
          </thead>
          <tbody>
            ${topTokens.map((t: any) => `
              <tr style="cursor:pointer" onclick="window.__navigate('tokens', '${t.id}')">
                <td class="flex-center">
                  ${t.icon ? `<img class="token-icon" src="${t.icon}" alt="${t.symbol}" onerror="this.style.display='none'" />` : '<div class="token-icon" style="background:var(--bg-elevated)"></div>'}
                  <span style="font-weight: 600;">${t.symbol}</span>
                  <span style="color: var(--text-muted); font-size: 11px;">${t.name}</span>
                </td>
                <td class="text-right">${formatUsd(t.priceUsd)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>

    <!-- Top Liquidity Pools -->
    <div class="card section" style="margin-top: var(--space-lg);">
      <div class="card-header">
        <span class="card-title">Top Liquidity Pools (V2)</span>
      </div>
      <table class="data-table">
        <thead>
          <tr><th>Pool</th><th>Fee</th><th class="text-right">TVL</th></tr>
        </thead>
        <tbody>
          ${topPoolsV2.map((p: any) => `
            <tr>
              <td class="flex-center">
                ${p.tokenA?.icon ? `<img class="token-icon" src="${p.tokenA.icon}" onerror="this.style.display='none'" />` : ''}
                <span style="font-weight: 600;">${p.tokenA?.symbol || '?'}</span>
                <span style="color: var(--text-muted)">/</span>
                ${p.tokenB?.icon ? `<img class="token-icon" src="${p.tokenB.icon}" onerror="this.style.display='none'" />` : ''}
                <span style="font-weight: 600;">${p.tokenB?.symbol || '?'}</span>
              </td>
              <td><span class="badge badge-token">${(p.fee / 10000).toFixed(2)}%</span></td>
              <td class="text-right" style="font-weight: 600;">${formatUsd(p.tvl)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;

  dashboardCache = { html, expiry: Date.now() + DASHBOARD_CACHE_TTL };
  return html;
}

// --- Charting Integration ---
let ecosystemChart: Chart | null = null;
let rawMetrics: any[] = [];
let rawMetricsExpiry = 0;

export async function initDashboardCharts() {
  const canvas = document.getElementById('ecosystemChart') as HTMLCanvasElement;
  if (!canvas) return;

  // Fetch metrics from server cache (refreshes every 10 min on server)
  if (rawMetrics.length === 0 || Date.now() > rawMetricsExpiry) {
    try {
      const result = await getEcosystemMetricsCached();
      rawMetrics = result.metrics || [];
      rawMetricsExpiry = Date.now() + 600000; // 10 min client-side TTL
    } catch {
      rawMetrics = [];
    }
  }

  updateChart('24h');

  // Expose toggle to window
  (window as any).__toggleChartRange = (range: '24h' | '7d') => {
    // Update active button state
    document.querySelectorAll('.toggle-btn').forEach(btn => btn.classList.remove('active'));
    document.querySelector(`.toggle-btn[onclick*="${range}"]`)?.classList.add('active');
    updateChart(range);
  };
}

function updateChart(range: '24h' | '7d') {
  const canvas = document.getElementById('ecosystemChart') as HTMLCanvasElement;
  if (!canvas || rawMetrics.length === 0) return;

  // Always destroy the old instance before creating a new one for DOM refreshes
  if (ecosystemChart) {
    ecosystemChart.destroy();
    ecosystemChart = null;
  }

  const hoursToDisplay = range === '24h' ? 24 : 168;
  const metrics = [...rawMetrics].reverse();
  
  // Group by timestamp
  const dataMap: Record<string, Record<string, number>> = {};
  metrics.forEach(m => {
    if (!dataMap[m.end_date]) dataMap[m.end_date] = {};
    dataMap[m.end_date][m.name] = m.total;
  });

  const allTimestamps = Object.keys(dataMap).sort();
  const timestamps = allTimestamps.slice(-hoursToDisplay);

  const datasets = [
    { label: 'HCS', key: 'new_hcs_transactions', color: '#818cf8' },
    { label: 'HTS', key: 'new_hts_transactions', color: '#4ade80' },
    { label: 'HSCS', key: 'new_hscs_transactions', color: '#f472b6' },
    { label: 'Crypto', key: 'new_crypto_transactions', color: '#fbbf24' },
    { label: 'HFS', key: 'new_hfs_transactions', color: '#60a5fa' },
    { label: 'Other', key: 'new_other_transactions', color: '#94a3b8' }
  ].map(ds => ({
    label: ds.label,
    data: timestamps.map(t => dataMap[t][ds.key] || 0),
    backgroundColor: ds.color,
    borderColor: ds.color,
    borderWidth: 0,
    borderRadius: 2,
    barPercentage: 0.8,
    categoryPercentage: 0.9,
    stack: 'hedera'
  }));

  ecosystemChart = new Chart(canvas, {
    type: 'bar',
    data: {
      labels: timestamps.map(t => {
        const d = new Date(t);
        return range === '24h' ? `${d.getHours()}:00` : `${d.getMonth() + 1}/${d.getDate()}`;
      }),
      datasets
    },
    options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {
            position: 'bottom',
            labels: {
              color: '#94a3b8',
              usePointStyle: true,
              pointStyle: 'circle',
              padding: 20,
              font: { size: 11, weight: 600 }
            }
          },
          tooltip: {
            mode: 'index',
            intersect: false,
            backgroundColor: 'rgba(15, 23, 42, 0.95)',
            titleColor: '#f1f5f9',
            bodyColor: '#94a3b8',
            borderColor: 'rgba(255,255,255,0.1)',
            borderWidth: 1,
            padding: 12,
            boxPadding: 4,
            usePointStyle: true,
            callbacks: {
                title: (items: any) => {
                    const date = new Date(timestamps[items[0].dataIndex]);
                    return date.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
                },
                label: (item: any) => {
                    return ` ${item.dataset.label}: ${item.raw.toLocaleString()}`;
                }
            }
          }
        },
        scales: {
          x: {
            stacked: true,
            grid: { display: false },
            ticks: { color: '#64748b', font: { size: 10 }, maxRotation: 0 }
          },
          y: {
            stacked: true,
            grid: { color: 'rgba(255,255,255,0.05)', drawTicks: false },
            ticks: { 
                color: '#64748b', 
                font: { size: 10 },
                callback: (val: any) => val >= 1000 ? (val / 1000).toFixed(0) + 'k' : val
            },
            border: { display: false }
          }
        }
      }
    });
}
