import { getSaucerTokens, getSaucerTokensDaily, getTokenInfo, getTopHolders, getKnownAccounts, getSaucerTokenDetail, getSaucerTokenVolume, getSaucerAssociatedPools, getHgraphHoldersCount } from '../api/client';
import { formatUsd, formatNumber, formatNumberExact, formatTokenAmount } from '../components/formatters';
import { resolveTokenMetadata, BLACKLISTED_TOKENS } from '../api/tokens';

export async function renderTokens(params?: string): Promise<string> {
  const [saucerTokens, dailyStats, known] = await Promise.all([
    getSaucerTokens(),
    getSaucerTokensDaily(),
    getKnownAccounts(),
  ]);

  // If a specific token is selected
  if (params && /^0\.0\.\d+$/.test(params)) {
    return renderTokenDetail(params, saucerTokens, known);
  }

  const hbarToken = saucerTokens.find((t: any) => t.id === '0.0.1456986');
  const hbarPrice = hbarToken?.priceUsd || 0;

  // Merge daily stats into token data
  const dailyMap: Record<string, any> = {};
  if (Array.isArray(dailyStats)) {
    for (const s of dailyStats) {
      dailyMap[s.tokenId] = s;
    }
  }

  // Token list view — prioritize by volume (high signal)
  const tokens = saucerTokens
    .filter((t: any) => t.id !== '0.0.1062664' && !BLACKLISTED_TOKENS.has(t.id)) // Ignore WHBAR old and scam tokens
    .map((t: any) => {
      const stats = dailyMap[t.id];
      // Convert tinybar volume/liquidity to USD
      // volume/liquidity are in tinybars (1e8) of HBAR
      const volHbar = stats ? (parseFloat(stats.volume) / 1e8) : 0;
      const liqHbar = stats ? (parseFloat(stats.liquidity) / 1e8) : 0;
      return {
        ...t,
        volumeUsd: volHbar * hbarPrice,
        liquidityUsd: liqHbar * hbarPrice
      };
    })
    .filter((t: any) => t.volumeUsd > 0 || t.liquidityUsd > 100) // Quality filter
    .sort((a: any, b: any) => b.volumeUsd - a.volumeUsd);

  return `
    <h1 class="page-title"><span class="icon" style="background: var(--accent-info); background: linear-gradient(135deg, rgba(106,173,212,0.15), rgba(56,189,248,0.15));"><svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--accent-info)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="8" r="6"/><path d="M18.09 10.37A6 6 0 1 1 10.34 18"/><path d="M7 6h1v4"/><path d="m16.71 13.88.7.71-2.82 2.82"/></svg></span>Token <span class="accent">Analytics</span></h1>
    <p class="page-subtitle">Explore HTS tokens on the Hedera network with live prices from SaucerSwap</p>

    <div style="margin: var(--space-lg) 0;">
      <input type="text" id="token-search-input" placeholder="Search by token ID (0.0.xxxxx)..." 
             style="padding: 10px 16px; background: var(--bg-input); border: 1px solid var(--border-subtle); border-radius: var(--radius-md); color: var(--text-primary); font-family: inherit; font-size: 14px; width: 100%; max-width: 400px; outline: none;"
             onkeydown="if(event.key==='Enter') window.__navigate('tokens', this.value.trim())" />
    </div>

    <div class="card">
      <table class="data-table">
        <thead>
          <tr>
            <th>#</th>
            <th>Token</th>
            <th class="text-right">Price</th>
            <th class="text-right">24h Vol</th>
            <th class="text-right">Liquidity</th>
          </tr>
        </thead>
        <tbody>
          ${tokens.slice(0, 50).map((t: any, i: number) => `
            <tr style="cursor:pointer" onclick="window.__navigate('tokens', '${t.id}')">
              <td style="color: var(--text-muted)">${i + 1}</td>
              <td class="flex-center">
                ${t.icon ? `<img class="token-icon" src="${t.icon}" onerror="this.style.display='none'" />` : '<div class="token-icon" style="background:var(--bg-elevated)"></div>'}
                <div>
                  <div style="font-weight: 600;">${t.symbol}</div>
                  <div style="color: var(--text-primary); font-size: 11px;">${t.name} · ${t.id}</div>
                </div>
              </td>
              <td class="text-right" style="font-weight: 600;">${formatUsd(t.priceUsd)}</td>
              <td class="text-right" style="font-weight: 600;">${formatUsd(t.volumeUsd)}</td>
              <td class="text-right" style="color: var(--accent-green);">${formatUsd(t.liquidityUsd)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
}

async function renderTokenDetail(tokenId: string, saucerTokens: any[], known: Record<string, any>): Promise<string> {
  // Resolve unified metadata
  const tokenMetadataMap = await resolveTokenMetadata([tokenId], saucerTokens, known);
  const metadata = tokenMetadataMap[tokenId];
  
  if (!metadata) {
    return `
      <div style="margin-bottom: var(--space-md);">
        <button class="btn btn-sm" onclick="window.__navigate('tokens')">← Back to Tokens</button>
      </div>
      <div class="card section" style="text-align: center; padding: var(--space-xl);">
        <h2 style="font-size: 24px; font-weight: 700; color: #fff;">Token Not Found</h2>
        <p style="color: var(--text-muted);">The token ID <strong>${tokenId}</strong> could not be resolved.</p>
      </div>
    `;
  }

  const decimals = metadata.decimals;
  const priceUsd = metadata.priceUsd;
  const scamBanner = metadata.isScam ? `
    <div style="background: rgba(239, 68, 68, 0.15); border: 1px solid var(--accent-red); padding: 16px; border-radius: 12px; margin-bottom: var(--space-lg); display: flex; align-items: center; gap: 16px;">
      <div style="font-size: 24px;">⚠️</div>
      <div>
        <h3 style="margin: 0; color: var(--accent-red); font-size: 16px; font-weight: 700;">Potential Scam Flagged</h3>
        <p style="margin: 4px 0 0; color: rgba(255, 255, 255, 0.8); font-size: 13px;"> This asset has been identified as a security risk or known scam by the community.</p>
      </div>
    </div>
  ` : '';
  
  // Calculate $1 USD threshold in tinybars
  const thresholdTinybars = priceUsd > 0 
    ? Math.floor((1.0 / priceUsd) * Math.pow(10, decimals)).toString() 
    : '0';

  const [tokenInfo, topHoldersResult, saucerDetail, dailyStats, associatedPools, hgraphHolders] = await Promise.all([
    getTokenInfo(tokenId).catch(() => null),
    getTopHolders(tokenId, 20).catch(() => ({ topHolders: [], totalHolders: 0, pagesScanned: 0 })),
    getSaucerTokenDetail(tokenId).catch(() => null),
    getSaucerTokenVolume(tokenId).catch(() => null),
    getSaucerAssociatedPools(tokenId).catch(() => []),
    getHgraphHoldersCount(tokenId, thresholdTinybars).catch(() => 0),
  ]);

  const totalSupply = tokenInfo ? parseInt(tokenInfo.total_supply || '0') / Math.pow(10, parseInt(tokenInfo.decimals || '0')) : 0;

  // Filter out any holders that are the seed token itself or others we ignore (like WHBAR old)
  // and prioritize identified labels
  const holders = (topHoldersResult.topHolders || [])
    .filter((h: any) => h.account !== '0.0.1062664')
    .map((b: any) => {
      const balance = formatTokenAmount(parseInt(b.balance), decimals);
      const pct = totalSupply > 0 ? (balance / totalSupply * 100) : 0;
      const label = known[b.account];
      return { ...b, balanceFormatted: balance, pct, label };
    })
    .filter((h: any) => h.balanceFormatted > 0);

  // Stats
  const fdv = priceUsd * totalSupply;
  const volume24h = parseFloat(dailyStats?.volumeUsd || '0');
  const priceChange24h = dailyStats ? ((dailyStats.closeUsd - dailyStats.openUsd) / dailyStats.openUsd * 100) : 0;

  // Calculate total liquidity (priority: SaucerSwap Global API)
  const totalLiquidity = saucerDetail?.liquidityUsd 
    ? parseFloat(saucerDetail.liquidityUsd) 
    : associatedPools.reduce((sum: number, p: any) => sum + parseFloat(p.liquidityUsd || 0), 0);

  // Concentration calculation
  const top10Pct = holders.slice(0, 10).reduce((sum: number, h: any) => sum + h.pct, 0);

  const ICON_COPY = `
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
      <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
    </svg>
  `;

  return `
    <div style="margin-bottom: var(--space-md);">
      <button class="btn btn-sm" onclick="window.__navigate('tokens')">← Back to Tokens</button>
    </div>

    ${scamBanner}

    <!-- Token Header -->
    <div class="card section" style="display: flex; gap: var(--space-xl); align-items: flex-start; flex-wrap: wrap;">
      <!-- Left side: Core Info (60%) -->
      <div style="flex: 0 0 60%; min-width: 350px;">
        <div style="display: flex; align-items: center; gap: var(--space-xl); margin-bottom: var(--space-lg);">
          ${metadata.icon || saucerDetail?.icon ? `<img class="token-icon" src="${metadata.icon || saucerDetail?.icon}" style="width: 72px; height: 72px; border-radius: 50%;" onerror="this.style.display='none'" />` : ''}
          <div>
            <div style="display: flex; align-items: baseline; gap: 12px;">
              <h2 style="font-size: 32px; font-weight: 800; margin:0;">${metadata.name || saucerDetail?.name || tokenId}</h2>
              <span style="color: var(--text-muted); font-size: 20px; font-weight: 600;">${metadata.symbol || saucerDetail?.symbol}</span>
            </div>
            <div style="display: flex; align-items: center; gap: 8px; margin-top: 4px;">
              <span style="color: var(--text-primary); font-family: var(--font-mono); font-size: 14px; opacity: 0.8;">${tokenId}</span>
              <button class="btn-copy" onclick="window.__copyText('${tokenId}')" title="Copy Token ID">${ICON_COPY}</button>
            </div>
            <div style="display: flex; align-items: baseline; gap: var(--space-md); margin-top: 12px;">
              ${metadata.priceUsd > 0 ? `<span style="font-size: 26px; font-weight: 700; color: #fff;">${formatUsd(metadata.priceUsd)}</span>` : ''}
              ${priceChange24h !== 0 ? `
                <span style="font-size: 15px; font-weight: 600; color: ${priceChange24h >= 0 ? 'var(--accent-green)' : 'var(--accent-red)'}">
                  ${priceChange24h >= 0 ? '▲' : '▼'} ${Math.abs(priceChange24h).toFixed(2)}%
                </span>
              ` : ''}
            </div>
          </div>
        </div>

        <div class="info-grid" style="grid-template-columns: repeat(3, 1fr); border-top: 1px solid var(--border-subtle); padding-top: var(--space-lg); gap: var(--space-lg) var(--space-xl);">
          <div class="meta-item">
            <span class="meta-label">24h Volume</span>
            <span class="meta-value" style="font-weight: 600;">${volume24h > 0 ? formatUsd(volume24h) : '—'}</span>
          </div>
          <div class="meta-item">
            <span class="meta-label">Total Supply</span>
            <span class="meta-value">${formatNumber(totalSupply, 0)}</span>
          </div>
          <div class="meta-item">
            <span class="meta-label">Holders ($1+):</span>
            <span class="meta-value" style="font-weight: 700;">${hgraphHolders > 0 ? formatNumberExact(hgraphHolders) : '—'}</span>
          </div>
          <div class="meta-item">
            <span class="meta-label">FDV</span>
            <span class="meta-value">${fdv > 0 ? formatUsd(fdv) : '—'}</span>
          </div>
          <div class="meta-item">
            <span class="meta-label">Liquidity (TVL)</span>
            <span class="meta-value" style="color: var(--accent-green);">${totalLiquidity > 0 ? formatUsd(totalLiquidity) : '—'}</span>
          </div>
          <div class="meta-item">
            <span class="meta-label">Treasury</span>
            <span class="meta-value account-link" onclick="window.__navigate('account', '${tokenInfo?.treasury_account_id}')">${tokenInfo?.treasury_account_id}</span>
          </div>
          <div class="meta-item">
            <span class="meta-label">Security</span>
            <span class="meta-value">
              ${tokenInfo?.admin_key ? '<span style="color: var(--accent-yellow);">⚠️ Mutable</span>' : '<span style="color: var(--accent-green);">✓ Immutable</span>'}
              ${tokenInfo?.wipe_key ? ' · <span style="color: var(--accent-red);">Wipe+</span>' : ''}
            </span>
          </div>
        </div>

        <div style="display: flex; gap: 12px; align-items: center; margin-top: var(--space-lg);">
          ${saucerDetail?.website ? `<a href="${saucerDetail.website}" target="_blank" class="btn btn-sm" title="Website">🌐 Web</a>` : ''}
          ${saucerDetail?.twitterHandle ? `<a href="https://twitter.com/${saucerDetail.twitterHandle}" target="_blank" class="btn btn-sm" title="Twitter">𝕏 Twitter</a>` : ''}
          <a href="https://hashscan.io/mainnet/token/${tokenId}" target="_blank" class="btn btn-sm" style="background: var(--bg-input); border-color: var(--border-subtle); color: var(--text-muted);">HashScan: ${tokenId} ↗</a>
        </div>
      </div>

      <!-- Right side: Description (40%) -->
      <div style="flex: 1; min-width: 300px; min-height: 100%;">
        <div style="font-size: 11px; text-transform: uppercase; letter-spacing: 0.05em; color: var(--text-muted); margin-bottom: 8px; font-weight: 700;">About Project</div>
        <div style="font-size: 13px; color: rgba(255, 255, 255, 0.9); line-height: 1.6; max-height: 350px; overflow-y: auto; background: rgba(0,0,0,0.15); padding: 18px; border-radius: 12px; border: 1px solid var(--border-subtle); white-space: pre-wrap;">${saucerDetail?.description || 'No project description available.'}</div>
      </div>
    </div>

    <div class="grid-2-1 section">
      <div style="display: flex; flex-direction: column; gap: var(--space-lg);">
        <!-- Price Chart Card -->
        <div class="card section" style="padding: 0; overflow: hidden; border: 1px solid var(--border-subtle);">
          ${(() => {
            const tokenNum = parseInt(tokenId.split('.')[2]);
            const evmAddress = '0x' + tokenNum.toString(16).padStart(40, '0');
            return `
            <div style="width: 100%; height: 500px; background: #0f1117;">
              <iframe
                id="geckoterminal-embed"
                title="GeckoTerminal Embed"
                src="https://www.geckoterminal.com/hedera-hashgraph/pools/${evmAddress}?embed=1&info=0&swaps=0&light_chart=0&chart_type=price&resolution=4h&bg_color=0f1117"
                frameborder="0"
                allow="clipboard-write"
                allowfullscreen
                style="width: 100%; height: 100%; border: none;"
                loading="lazy">
              </iframe>
            </div>`;
          })()}
        </div>
      </div>

      <div style="display: flex; flex-direction: column; gap: var(--space-lg);">

        <!-- Top Holders -->
        <div class="card section">
        <div class="card-header">
          <span class="card-title">Top Holders</span>
          <span style="color: var(--text-muted); font-size: 12px;">Top 10: ${top10Pct.toFixed(1)}%</span>
        </div>
        
        <!-- Concentration Bar -->
        <div style="margin-bottom: var(--space-md);">
          <div style="display: flex; align-items: center; gap: var(--space-sm); margin-bottom: 4px;">
            <span style="font-size: 11px; color: var(--text-muted);">Holder Concentration</span>
            <span style="font-size: 11px; font-weight: 600; color: ${top10Pct > 80 ? 'var(--accent-red)' : top10Pct > 50 ? 'var(--accent-yellow)' : 'var(--accent-green)'};">
              ${top10Pct > 80 ? 'Very Concentrated' : top10Pct > 50 ? 'Moderate' : 'Distributed'}
            </span>
          </div>
          <div style="height: 8px; background: var(--bg-elevated); border-radius: 4px; overflow: hidden;">
            <div style="height: 100%; width: ${Math.min(top10Pct, 100)}%; background: linear-gradient(90deg, var(--accent-red), var(--accent-yellow), var(--accent-green)); border-radius: 4px;"></div>
          </div>
        </div>
        
        <table class="data-table">
          <thead>
            <tr><th>#</th><th>Account</th><th class="text-right">Balance</th><th class="text-right">%</th></tr>
          </thead>
          <tbody>
            ${holders.map((h: any, i: number) => {
              const usdValue = h.balanceFormatted * metadata.priceUsd;
              let labelHtml = '';
              if (h.label) {
                const isPool = h.label.type === 'saucerswap-pool';
                const isV2 = h.label.name.includes('V2');
                
                if (isPool) {
                   const chipColor = isV2 ? '#d6caff' : '#7c96ff';
                   labelHtml = `<span class="badge" style="margin-left: 6px; background: ${chipColor}; color: #000; border: none; font-weight: 600; padding: 2px 10px;">${h.label.name}</span>`;
                } else {
                   // Fallback to our existing design system badge classes or a generic token/defi one
                   const typeClass = h.label.type ? `badge-${h.label.type}` : 'badge-token';
                   labelHtml = `<span class="badge ${typeClass}" style="margin-left: 6px; padding: 2px 10px; border: none;">${h.label.name}</span>`;
                }
              }

              return `
              <tr>
                <td style="color: var(--text-muted)">${i + 1}</td>
                <td>
                  <span class="account-link" onclick="window.__navigate('account', '${h.account}')">${h.account}</span>
                  ${labelHtml}
                </td>
                <td class="text-right">
                   <div style="font-weight: 600;">${formatNumber(h.balanceFormatted)}</div>
                   <div style="font-size: 11px; color: var(--accent-green);">${usdValue > 0 ? formatUsd(usdValue) : '—'}</div>
                </td>
                <td class="text-right" style="font-weight: 600;">${h.pct.toFixed(2)}%</td>
              </tr>
            `;}).join('')}
          </tbody>
        </table>
      </div>
    </div>
  </div>

    <!-- Associated Liquidity Pools -->
    <div class="card section">
      <div class="card-header">
        <span class="card-title">Liquidity Pools</span>
        <span style="color: var(--text-muted); font-size: 12px;">Total Value Locked: ${formatUsd(totalLiquidity)}</span>
      </div>
      <table class="data-table">
        <thead>
          <tr>
            <th>Pool Pair</th>
            <th>Type</th>
            <th class="text-right">Price</th>
            <th class="text-right">TVL</th>
            <th class="text-right">24h Volume</th>
            <th class="text-right">Fee</th>
            <th class="text-right">Contract</th>
          </tr>
        </thead>
        <tbody>
          ${associatedPools.sort((a: any, b: any) => (b.liquidityUsd || 0) - (a.liquidityUsd || 0)).slice(0, 10).map((p: any) => {
            const isV2 = p.hasOwnProperty('sqrtRatioX96');
            const fee = p.fee ? (p.fee / 10000).toFixed(2) : '0.30';
            const price = parseFloat(p.priceUsd || 0);
            return `
            <tr>
              <td>
                <div style="font-weight: 600;">${p.tokenA.symbol} / ${p.tokenB.symbol}</div>
                <div style="font-size: 11px; color: var(--text-muted);">${p.tokenA.name} / ${p.tokenB.name}</div>
              </td>
              <td>
                <span class="badge" style="background: ${isV2 ? '#d6caff' : '#7c96ff'}; color: #000; font-weight: 600;">
                  ${isV2 ? 'V2' : 'V1'}
                </span>
              </td>
              <td class="text-right">${formatUsd(price)}</td>
              <td class="text-right" style="font-weight: 600; color: var(--accent-green);">${formatUsd(p.liquidityUsd || 0)}</td>
              <td class="text-right">${formatUsd(p.volumeUsd || 0)}</td>
              <td class="text-right">${fee}%</td>
              <td class="text-right" style="font-family: monospace; font-size: 12px;">
                <a href="https://hashscan.io/mainnet/contract/${p.contractId}" target="_blank" style="color: var(--text-muted); text-decoration: none;">${p.contractId} ↗</a>
              </td>
            </tr>
            `;
          }).join('')}
        </tbody>
      </table>
      ${associatedPools.length > 10 ? `<p style="text-align: center; color: var(--text-muted); font-size: 12px; margin-top: 15px;">+ ${associatedPools.length - 10} more pools</p>` : ''}
    </div>
  `;
}
