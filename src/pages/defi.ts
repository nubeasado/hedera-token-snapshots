import { getBonzoData, getSaucerTokens } from '../api/client';
import { formatUsd } from '../components/formatters';

export async function renderDefi(): Promise<string> {
  const [bonzoData, saucerTokens] = await Promise.all([
    getBonzoData(),
    getSaucerTokens().catch(() => []),
  ]);

  const priceMap: Record<string, any> = {};
  for (const t of saucerTokens) priceMap[t.id] = t;

  const reserves = bonzoData.reserves || [];

  // Enrich reserves with price data
  const enrichedReserves = reserves.map((r: any) => {
    const saucerToken = priceMap[r.hts_address];
    return {
      ...r,
      priceUsd: saucerToken?.priceUsd || 0,
      icon: saucerToken?.icon || null,
    };
  });

  return `
    <h1 class="page-title"><span class="icon" style="background: linear-gradient(135deg, rgba(52,211,153,0.15), rgba(45,212,191,0.15));"><svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--accent-green)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="20" height="14" x="2" y="5" rx="2"/><line x1="2" x2="22" y1="10" y2="10"/></svg></span>DeFi <span class="accent">Overview</span></h1>
    <p class="page-subtitle">Bonzo Finance lending protocol — supply, borrow, and risk parameters for all reserves</p>

    <!-- Protocol Info -->
    <div class="stats-grid">
      <div class="card">
        <div class="card-title">Protocol</div>
        <div class="card-value" style="font-size: 20px;">Bonzo Finance</div>
        <div style="color: var(--text-muted); font-size: 12px; margin-top: 4px;">Aave V2 fork on Hedera</div>
      </div>
      <div class="card">
        <div class="card-title">Active Reserves</div>
        <div class="card-value">${reserves.filter((r: any) => r.active).length}</div>
      </div>
      <div class="card">
        <div class="card-title">Network</div>
        <div class="card-value" style="font-size: 20px;">${bonzoData.network_name || 'mainnet'}</div>
        <div style="color: var(--text-muted); font-size: 12px; margin-top: 4px;">Chain ID: ${bonzoData.chain_id}</div>
      </div>
      <div class="card">
        <div class="card-title">Lending Pool</div>
        <div class="card-value" style="font-size: 12px; font-family: monospace; word-break: break-all;">
          <a href="https://hashscan.io/mainnet/contract/${bonzoData.lending_pool_address}" target="_blank" 
             style="color: var(--accent-cyan);">${bonzoData.lending_pool_address?.slice(0, 20)}...</a>
        </div>
      </div>
    </div>

    <!-- Reserves Table -->
    <div class="card">
      <div class="card-header">
        <span class="card-title">Lending Markets</span>
        <a href="https://app.bonzo.finance" target="_blank" class="btn btn-sm">Open Bonzo App ↗</a>
      </div>
      <table class="data-table">
        <thead>
          <tr>
            <th>Asset</th>
            <th class="text-right">Price</th>
            <th class="text-right">LTV</th>
            <th class="text-right">Liq. Threshold</th>
            <th class="text-right">Liq. Bonus</th>
            <th class="text-right">Reserve Factor</th>
            <th class="text-center">Borrow</th>
            <th class="text-center">Status</th>
          </tr>
        </thead>
        <tbody>
          ${enrichedReserves.map((r: any) => {
            const ltv = (r.ltv * 100).toFixed(1);
            const liqThreshold = (r.liquidation_threshold * 100).toFixed(1);
            const liqBonus = ((r.liquidation_bonus - 1) * 100).toFixed(1);
            const reserveFactor = (r.reserve_factor * 100).toFixed(1);
            
            return `
              <tr style="cursor:pointer" onclick="window.__navigate('tokens', '${r.hts_address}')">
                <td class="flex-center">
                  ${r.icon ? `<img class="token-icon" src="${r.icon}" onerror="this.style.display='none'" />` : ''}
                  <div>
                    <div style="font-weight: 600;">${r.symbol}</div>
                    <div style="color: var(--text-muted); font-size: 11px;">${r.name} · ${r.hts_address}</div>
                  </div>
                </td>
                <td class="text-right">${r.priceUsd > 0 ? formatUsd(r.priceUsd) : '—'}</td>
                <td class="text-right">
                  <span style="color: ${parseFloat(ltv) >= 60 ? 'var(--accent-green)' : parseFloat(ltv) >= 30 ? 'var(--accent-yellow)' : 'var(--accent-red)'}; font-weight: 600;">
                    ${ltv}%
                  </span>
                </td>
                <td class="text-right">${liqThreshold}%</td>
                <td class="text-right">${liqBonus}%</td>
                <td class="text-right">${reserveFactor}%</td>
                <td class="text-center">
                  ${r.variable_borrowing_enabled ? '<span class="badge badge-bonzo">Variable</span>' : ''}
                  ${r.stable_borrowing_enabled ? '<span class="badge badge-defi">Stable</span>' : ''}
                  ${!r.variable_borrowing_enabled && !r.stable_borrowing_enabled ? '<span style="color: var(--text-muted);">—</span>' : ''}
                </td>
                <td class="text-center">
                  ${r.active ? '<span style="color: var(--accent-green);">● Active</span>' : '<span style="color: var(--text-muted);">○ Inactive</span>'}
                  ${r.frozen ? '<span class="badge badge-whale" style="margin-left:4px;">Frozen</span>' : ''}
                </td>
              </tr>
            `;
          }).join('')}
        </tbody>
      </table>
    </div>

    <!-- Risk Parameters Legend -->
    <div class="card" style="margin-top: var(--space-lg);">
      <div class="card-header">
        <span class="card-title">Risk Parameters Guide</span>
      </div>
      <div class="info-grid">
        <div class="meta-item">
          <span class="meta-label">LTV (Loan-to-Value)</span>
          <span class="meta-value" style="font-size: 12px;">Max borrow power as % of collateral. Higher = can borrow more.</span>
        </div>
        <div class="meta-item">
          <span class="meta-label">Liquidation Threshold</span>
          <span class="meta-value" style="font-size: 12px;">Point at which a position becomes liquidatable.</span>
        </div>
        <div class="meta-item">
          <span class="meta-label">Liquidation Bonus</span>
          <span class="meta-value" style="font-size: 12px;">Discount liquidators receive when liquidating a position.</span>
        </div>
        <div class="meta-item">
          <span class="meta-label">Reserve Factor</span>
          <span class="meta-value" style="font-size: 12px;">% of borrow interest that goes to protocol treasury.</span>
        </div>
      </div>
    </div>
  `;
}
