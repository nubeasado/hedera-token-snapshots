import { getAccount, getAccountTokens, getAccountNfts, getTransactions, getSaucerTokens, getKnownAccounts, resolveNftMetadata, getIpfsImageUrl, getMirrorNext } from '../api/client';
import { formatUsd, formatNumber, formatTokenAmount, formatDetailedTimestamp } from '../components/formatters';

declare global {
  interface Window {
    __switchTab: (tabId: string, btn: HTMLButtonElement) => void;
    __loadMoreNfts: (btn: HTMLButtonElement, nextUrl: string) => void;
  }
}

window.__switchTab = (tabId: string, btn: HTMLButtonElement) => {
  const tabs = btn.parentElement?.children;
  if (tabs) {
    for (let i = 0; i < tabs.length; i++) {
      tabs[i].classList.remove('active');
    }
  }
  btn.classList.add('active');
  const card = btn.closest('.card');
  if (card) {
    const contents = card.querySelectorAll('.tab-content');
    contents.forEach((el: any) => el.style.display = 'none');
    const target = card.querySelector(`#${tabId}`);
    if (target) (target as HTMLElement).style.display = tabId === 'nft-gallery-tab' ? 'grid' : 'block';
  }
};

window.__loadMoreNfts = async (btn: HTMLButtonElement, nextUrl: string) => {
  const originalText = btn.innerText;
  btn.innerText = 'Loading...';
  btn.disabled = true;
  try {
    const data = await getMirrorNext(nextUrl);
    
    const resolvedNfts = await Promise.all(
      (data.nfts || []).map(async (nft: any) => {
        try {
          const base64Meta = nft.metadata;
          if (!base64Meta) return { ...nft, meta: { name: 'Unknown NFT', imageResolved: '' } };
          const meta = await resolveNftMetadata(base64Meta);
          let imageUrl = meta.image || meta.picture || '';
          if (imageUrl.startsWith('ipfs://')) imageUrl = getIpfsImageUrl(imageUrl);
          else if (imageUrl.startsWith('ar://')) imageUrl = imageUrl.replace('ar://', 'https://arweave.net/');
          return { ...nft, meta: { ...meta, imageResolved: imageUrl } };
        } catch (e) {
          return { ...nft, meta: { name: 'Unknown', imageResolved: '' } };
        }
      })
    );

    const listHtml = resolvedNfts.map(nft => `
      <tr onclick="window.open('https://hashscan.io/mainnet/token/${nft.token_id}', '_blank')" style="cursor:pointer">
        <td class="flex-center">
          <div style="width: 32px; height: 32px; border-radius: 4px; overflow: hidden; background: var(--bg-input); flex-shrink: 0; display: flex; align-items: center; justify-content: center;">
            ${nft.meta.imageResolved ? `<img src="${nft.meta.imageResolved}" style="width: 100%; height: 100%; object-fit: cover;" onerror="this.onerror=null; this.src=''; this.alt='No Image'; this.style.opacity='0';" />` : '<span style="font-size:10px;color:var(--text-muted)">N/A</span>'}
          </div>
          <span style="font-weight: 500; text-overflow: ellipsis; overflow: hidden; white-space: nowrap; max-width: 200px;">${nft.meta.name || 'Unknown NFT'}</span>
        </td>
        <td style="font-family: var(--font-mono); font-size: 13px;">${nft.token_id}</td>
        <td style="font-family: var(--font-mono); font-size: 13px;">#${nft.serial_number}</td>
      </tr>
    `).join('');

    const galleryHtml = resolvedNfts.map(nft => `
      <div class="nft-card" style="background: var(--bg-elevated); border: 1px solid var(--border-subtle); border-radius: var(--radius-md); overflow: hidden; display: flex; flex-direction: column; cursor: pointer;" onclick="window.open('https://hashscan.io/mainnet/token/${nft.token_id}', '_blank')">
        <div style="aspect-ratio: 1; background: var(--bg-input); position: relative;">
          ${nft.meta.imageResolved ? `<img src="${nft.meta.imageResolved}" style="width: 100%; height: 100%; object-fit: cover;" onerror="this.onerror=null; this.closest('div').innerHTML='<div style=\\'width:100%;height:100%;display:flex;align-items:center;justify-content:center;color:var(--text-muted)\\'>No Image</div>';" />` : '<div style="width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; color: var(--text-muted);">No Image</div>'}
        </div>
        <div style="padding: 12px;">
          <div style="font-weight: 600; font-size: 14px; text-overflow: ellipsis; overflow: hidden; white-space: nowrap;" title="${nft.meta.name || 'Unknown NFT'}">${nft.meta.name || 'Unknown NFT'}</div>
          <div style="color: var(--text-secondary); font-size: 12px; margin-top: 4px; font-family: var(--font-mono);">#${nft.serial_number}</div>
        </div>
      </div>
    `).join('');

    document.getElementById('nft-list-tbody')?.insertAdjacentHTML('beforeend', listHtml);
    document.getElementById('nft-gallery-grid')?.insertAdjacentHTML('beforeend', galleryHtml);

    const nextLink = data.links?.next;
    document.querySelectorAll('.nft-pagination-container').forEach(container => {
      if (nextLink) {
        container.innerHTML = `<button class="btn btn-sm" onclick="window.__loadMoreNfts(this, '${nextLink}')">View More</button>`;
      } else {
        container.innerHTML = '';
      }
    });
  } catch (err) {
    console.error(err);
    btn.innerText = 'Error loading';
  } finally {
    if (btn.innerText === 'Loading...') btn.innerText = originalText;
    btn.disabled = false;
  }
};
import { groupTransactions, summarizeActivity, renderActivityRow } from '../components/activity';
import { resolveTokenMetadata, BLACKLISTED_TOKENS } from '../api/tokens';

export async function renderAccount(params?: string): Promise<string> {
  if (!params || !params.trim()) {
    return `
      <div class="search-hero">
        <h1>Account Explorer</h1>
        <p style="color: var(--text-secondary); margin-bottom: var(--space-lg);">Search any Hedera account to view balances, tokens & transactions</p>
        <div class="hero-search">
          <span class="search-icon"><svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg></span>
          <input type="text" id="account-search" placeholder="Enter account ID (e.g. 0.0.16852)..." 
                 onkeydown="if(event.key==='Enter') window.__navigate('account', this.value.trim())" autofocus />
        </div>
      </div>
    `;
  }

  // Handle pagination params
  const [accountId, queryStr] = params.trim().split('?');
  const queryParams = new URLSearchParams(queryStr || '');
  const timestamp = queryParams.get('timestamp');

  const [account, tokensResult, saucerTokens, known, txResult, nftsResult] = await Promise.all([
    getAccount(accountId).catch(() => null),
    getAccountTokens(accountId).catch(() => ({ tokens: [] })),
    getSaucerTokens().catch(() => []),
    getKnownAccounts(),
    getTransactions({ 
      'account.id': accountId, 
      limit: '300', 
      order: 'desc',
      ...(timestamp ? { timestamp: `lt:${timestamp}` } : {})
    }).catch(() => ({ transactions: [] })),
    getAccountNfts(accountId, 10).catch(() => ({ nfts: [] })),
  ]);

  const nextLink = txResult.links?.next;
  const nextTimestamp = nextLink ? new URLSearchParams(nextLink.split('?')[1]).get('timestamp')?.replace('lt:', '') : null;

  if (!account) {
    return `
      <div style="margin-bottom: var(--space-md);">
        <button class="btn btn-sm" onclick="window.__navigate('account')">← Back to Explorer</button>
      </div>
      <div class="card section" style="text-align: center; padding: 60px;">
        <div style="font-size: 48px; margin-bottom: 20px;">👤</div>
        <h2 style="font-size: 24px; font-weight: 700; color: #fff;">Account Not Found</h2>
        <p style="color: var(--text-muted); max-width: 400px; margin: 0 auto 20px;">The ID <strong>${accountId}</strong> could not be resolved as an active Hedera account or contract.</p>
        <div style="display: flex; gap: 12px; justify-content: center;">
          <button class="btn btn-sm" onclick="window.__navigate('dashboard')">Back to Dashboard</button>
          <a href="https://hashscan.io/mainnet/account/${accountId}" target="_blank" class="btn btn-sm" style="background: var(--bg-input); border-color: var(--border-subtle);">View on HashScan ↗</a>
        </div>
      </div>
    `;
  }

  // Identify all unique token IDs involved in holdings or activity
  const tokensInBalances = (tokensResult.tokens || []).map((t: any) => t.token_id);
  const tokensInActivity = new Set<string>();
  (txResult.transactions || []).forEach((tx: any) => {
    (tx.token_transfers || []).forEach((tt: any) => tokensInActivity.add(tt.token_id));
  });
  const allTokenIds = Array.from(new Set(['0.0.1456986', ...tokensInBalances, ...Array.from(tokensInActivity)]));

  // Resolve metadata for all involved tokens
  const priceMap = await resolveTokenMetadata(allTokenIds, saucerTokens, known);
  const hbarPrice = priceMap['0.0.1456986']?.priceUsd || 0;

  const label = known[accountId];
  const hbarBalance = (account.balance?.balance || 0) / 1e8;
  const hbarValue = hbarBalance * hbarPrice;

  // Resolve NFTs
  const resolvedNfts = await Promise.all(
    (nftsResult.nfts || []).map(async (nft: any) => {
      try {
        const base64Meta = nft.metadata;
        if (!base64Meta) return { ...nft, meta: { name: 'Unknown NFT', imageResolved: '' } };

        const meta = await resolveNftMetadata(base64Meta);
        
        let imageUrl = meta.image || meta.picture || '';
        if (imageUrl.startsWith('ipfs://')) {
          imageUrl = getIpfsImageUrl(imageUrl);
        } else if (imageUrl.startsWith('ar://')) {
          imageUrl = imageUrl.replace('ar://', 'https://arweave.net/');
        }

        return { ...nft, meta: { ...meta, imageResolved: imageUrl } };
      } catch (e) {
        return { ...nft, meta: { name: 'Unknown', imageResolved: '' } };
      }
    })
  );

  const nftTokenIds = new Set(resolvedNfts.map(n => n.token_id));

  const holdings = (tokensResult.tokens || [])
    .map((t: any) => {
      const info = priceMap[t.token_id];
      const decimals = info?.decimals || t.decimals || 0;
      const balance = formatTokenAmount(t.balance, decimals);
      const usdValue = info ? balance * info.priceUsd : 0;
      return {
        tokenId: t.token_id, balance: t.balance, balanceFormatted: balance, usdValue,
        symbol: info?.symbol || t.token_id, name: info?.name || '', icon: info?.icon || '', decimals,
      };
    })
    .filter((h: any) => h.balance > 0 && h.tokenId !== '0.0.1062664' && (!nftTokenIds.has(h.tokenId) || h.decimals > 0))
    .sort((a: any, b: any) => b.usdValue - a.usdValue);

  const totalValue = hbarValue + holdings.reduce((sum: number, h: any) => sum + h.usdValue, 0);

  // Chart data for breakdown
  const chartItems = [
    { label: 'HBAR', value: hbarValue, color: '#00d4ff' },
    ...holdings.slice(0, 8).map((h: any, i: number) => ({
      label: h.symbol,
      value: h.usdValue,
      color: ['#10b981', '#8b5cf6', '#f59e0b', '#ef4444', '#f97316', '#06b6d4', '#ec4899', '#84cc16'][i],
    }))
  ].filter(c => c.value > 0);

  // Group and Process Activity
  const groups = groupTransactions(txResult.transactions);
  const isDateMode = localStorage.getItem('timeMode') === 'abs';

  const ICON_COPY = `
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
      <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
    </svg>
  `;

  return `
    <div class="card account-header-card section">
      <div class="intel-header">
        <!-- Column 1: Identity & Wealth -->
        <div class="intel-col-identity">
          <div class="intel-label">Entity</div>
          
          ${label ? `
            <div class="intel-entity-name">${label.name}</div>
            <div class="intel-id-row">
              <span class="intel-id-text">${accountId}</span>
              <button class="btn-copy" onclick="window.__copyText('${accountId}')" title="Copy Account ID">${ICON_COPY}</button>
              <span class="badge badge-${label.type}">${label.type.toUpperCase()}</span>
            </div>
          ` : `
            <div class="intel-entity-name" style="display: flex; align-items: center; gap: 12px;">
              ${accountId}
              <button class="btn-copy" onclick="window.__copyText('${accountId}')" style="margin-top: 4px;" title="Copy Account ID">${ICON_COPY}</button>
            </div>
          `}

          <div class="intel-worth-hero">
            <div class="worth-label">Total Portfolio Value</div>
            <div class="worth-value">${formatUsd(totalValue)}</div>
          </div>
        </div>

        <!-- Column 2: Metadata Grid -->
        <div class="intel-col-meta">
          <div class="intel-label">Entity Details</div>
          <div class="details-grid">
            <!-- Row 1 -->
            <div class="detail-item">
              <span class="detail-label">Created</span>
              <span class="detail-value" style="font-size: 12px;">${formatDetailedTimestamp(account.created_timestamp)}</span>
            </div>
            <div class="detail-item" style="justify-content: flex-end;">
              <a href="https://hashscan.io/mainnet/account/${accountId}" target="_blank" class="btn-explorer">
                HashScan Explorer ↗
              </a>
            </div>
            
            <!-- Row 2 -->
            <div class="detail-item">
              <span class="detail-label">EVM Address</span>
              <div style="display: flex; align-items: center; gap: 4px;">
                <span class="detail-value" style="font-family: var(--font-mono); font-size: 11px;">
                  ${account.evm_address ? `${account.evm_address.slice(0, 10)}...${account.evm_address.slice(-8)}` : '—'}
                </span>
                ${account.evm_address ? `<button class="btn-copy" onclick="window.__copyText('${account.evm_address}')" title="Copy EVM Address">${ICON_COPY}</button>` : ''}
              </div>
            </div>
            <div class="detail-item">
              <span class="detail-label">Key Type</span>
              <span class="detail-value">${account.key?._type === 'ED25519' ? 'Ed25519' : (account.key?._type === 'ECDSA_SECP256K1' ? 'ECDSA' : account.key?._type || '—')}</span>
            </div>

            <!-- Row 3 -->
            <div class="detail-item">
              <span class="detail-label">Staked To</span>
              <span class="detail-value">
                ${account.staked_node_id !== null 
                  ? (known[`0.0.${parseInt(account.staked_node_id) + 3}`]?.name || `Node ${account.staked_node_id}`) 
                  : 'None'}
              </span>
            </div>
            <div class="detail-item">
              <span class="detail-label">Pending Rewards</span>
              <span class="detail-value" style="color: var(--accent-green);">
                ${account.pending_reward > 0 
                  ? `${formatNumber(account.pending_reward / 1e8)} HBAR (${formatUsd((account.pending_reward / 1e8) * hbarPrice)})` 
                  : '0.00 HBAR'}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>

    <div class="grid-2">
      <!-- Balances Card -->
      <div class="card section">
        <div class="card-header" style="flex-direction: column; align-items: flex-start; gap: 12px; border-bottom: 1px solid var(--border-subtle); padding-bottom: 12px; margin-bottom: 0;">
          <span class="card-title">Balances</span>
          <div class="tabs">
            <button class="tab-btn active" onclick="window.__switchTab('fungible-tab', this)">Tokens</button>
            <button class="tab-btn" onclick="window.__switchTab('nft-list-tab', this)">NFTs</button>
            <button class="tab-btn" onclick="window.__switchTab('nft-gallery-tab', this)">Gallery</button>
          </div>
        </div>

        <div id="fungible-tab" class="tab-content" style="display: block;">
          <table class="data-table">
            <thead>
              <tr><th>Asset</th><th class="text-right">Balance</th><th class="text-right">Value</th></tr>
            </thead>
            <tbody>
              <tr style="background: rgba(0, 212, 255, 0.03);">
                <td class="flex-center">
                  ${priceMap['0.0.1456986']?.icon ? `<img class="token-icon" src="${priceMap['0.0.1456986'].icon}" />` : 'ℏ'}
                  HBAR
                </td>
                <td class="text-right">${formatNumber(hbarBalance)}</td>
                <td class="text-right">${formatUsd(hbarValue)}</td>
              </tr>
              ${holdings.map((h: any) => `
                <tr onclick="window.__navigate('tokens', '${h.tokenId}')" style="cursor:pointer">
                  <td class="flex-center">
                     ${h.icon ? `<img class="token-icon" src="${h.icon}" onerror="this.style.display='none'" />` : ''}
                     <div style="display: flex; flex-direction: column;">
                       <span style="font-weight: 500;">${h.symbol}</span>
                       ${BLACKLISTED_TOKENS.has(h.tokenId) ? '<span style="color: var(--accent-red); font-size: 10px; font-weight: 700;">⚠️ SCAM</span>' : ''}
                     </div>
                  </td>
                  <td class="text-right">${formatNumber(h.balanceFormatted)}</td>
                  <td class="text-right">${formatUsd(h.usdValue)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>

        <div id="nft-list-tab" class="tab-content" style="display: none;">
          <table class="data-table">
            <thead>
              <tr><th>Asset</th><th>Token ID</th><th>Serial</th></tr>
            </thead>
            <tbody id="nft-list-tbody">
              ${resolvedNfts.length === 0 ? '<tr><td colspan="3" style="text-align: center; color: var(--text-muted); padding: var(--space-lg);">No NFTs found</td></tr>' : resolvedNfts.map(nft => `
                <tr onclick="window.open('https://hashscan.io/mainnet/token/${nft.token_id}', '_blank')" style="cursor:pointer">
                  <td class="flex-center">
                    <div style="width: 32px; height: 32px; border-radius: 4px; overflow: hidden; background: var(--bg-input); flex-shrink: 0; display: flex; align-items: center; justify-content: center;">
                      ${nft.meta.imageResolved ? `<img src="${nft.meta.imageResolved}" style="width: 100%; height: 100%; object-fit: cover;" onerror="this.onerror=null; this.src=''; this.alt='No Image'; this.style.opacity='0';" />` : '<span style="font-size:10px;color:var(--text-muted)">N/A</span>'}
                    </div>
                    <span style="font-weight: 500; text-overflow: ellipsis; overflow: hidden; white-space: nowrap; max-width: 200px;">${nft.meta.name || 'Unknown NFT'}</span>
                  </td>
                  <td style="font-family: var(--font-mono); font-size: 13px;">${nft.token_id}</td>
                  <td style="font-family: var(--font-mono); font-size: 13px;">#${nft.serial_number}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
          ${nftsResult.links?.next ? `
            <div style="padding: var(--space-md); text-align: center;" class="nft-pagination-container">
              <button class="btn btn-sm" onclick="window.__loadMoreNfts(this, '${nftsResult.links.next}')">View More</button>
            </div>
          ` : ''}
        </div>

        <div id="nft-gallery-tab" class="tab-content" style="display: none;">
          <div id="nft-gallery-grid" style="display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-md); padding-top: var(--space-md);">
            ${resolvedNfts.length === 0 ? '<div style="color: var(--text-muted); grid-column: 1 / -1; text-align: center; padding: var(--space-lg);">No NFTs found</div>' : resolvedNfts.map(nft => `
              <div class="nft-card" style="background: var(--bg-elevated); border: 1px solid var(--border-subtle); border-radius: var(--radius-md); overflow: hidden; display: flex; flex-direction: column; cursor: pointer;" onclick="window.open('https://hashscan.io/mainnet/token/${nft.token_id}', '_blank')">
                <div style="aspect-ratio: 1; background: var(--bg-input); position: relative;">
                  ${nft.meta.imageResolved ? `<img src="${nft.meta.imageResolved}" style="width: 100%; height: 100%; object-fit: cover;" onerror="this.onerror=null; this.closest('div').innerHTML='<div style=\\'width:100%;height:100%;display:flex;align-items:center;justify-content:center;color:var(--text-muted)\\'>No Image</div>';" />` : '<div style="width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; color: var(--text-muted);">No Image</div>'}
                </div>
                <div style="padding: 12px;">
                  <div style="font-weight: 600; font-size: 14px; text-overflow: ellipsis; overflow: hidden; white-space: nowrap;" title="${nft.meta.name || 'Unknown NFT'}">${nft.meta.name || 'Unknown NFT'}</div>
                  <div style="color: var(--text-secondary); font-size: 12px; margin-top: 4px; font-family: var(--font-mono);">#${nft.serial_number}</div>
                </div>
              </div>
            `).join('')}
          </div>
          ${nftsResult.links?.next ? `
            <div style="padding: var(--space-md); text-align: center; margin-top: var(--space-sm);" class="nft-pagination-container">
              <button class="btn btn-sm" onclick="window.__loadMoreNfts(this, '${nftsResult.links.next}')">View More</button>
            </div>
          ` : ''}
        </div>
      </div>

      <!-- Portfolio Breakdown -->
      <div class="card section">
        <div class="card-header"><span class="card-title">Portfolio Breakdown</span></div>
        <div style="display: flex; flex-direction: column; gap: var(--space-sm);">
          ${chartItems.map(item => {
            const pct = totalValue > 0 ? (item.value / totalValue * 100) : 0;
            return `
              <div style="display: flex; align-items: center; gap: var(--space-sm);">
                <div style="width: 12px; height: 12px; border-radius: 3px; background: ${item.color}; flex-shrink: 0;"></div>
                <span style="flex: 1; font-weight: 500; font-size: 13px;">${item.label}</span>
                <span style="color: var(--text-secondary); font-size: 12px;">${pct.toFixed(1)}%</span>
                <span style="font-weight: 600; font-size: 13px; min-width: 80px; text-align: right;">${formatUsd(item.value)}</span>
              </div>
              <div style="height: 4px; background: var(--bg-elevated); border-radius: 2px; overflow: hidden;">
                <div style="height: 100%; width: ${Math.min(pct, 100)}%; background: ${item.color}; border-radius: 2px;"></div>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    </div>

    <!-- Transaction History -->
    <div class="card section">
      <div class="card-header">
        <span class="card-title">Activity</span>
        <span style="color: var(--text-muted); font-size: 12px; margin-left: 8px;">
          Showing ${Math.min(groups.length, 25)} consolidated events
        </span>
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
            <th>To</th>
            <th>Amount</th>
            <th class="text-right">USD</th>
          </tr>
        </thead>
        <tbody>
          ${groups.slice(0, 25).map(g => {
            const summary = summarizeActivity(g, accountId, priceMap, known);
            return renderActivityRow(summary, known, isDateMode);
          }).join('')}

        </tbody>
      </table>

      <!-- Pagination -->
      <div class="pagination-bar">
        ${nextTimestamp ? `
          <button class="btn btn-sm" onclick="window.__navigate('account', '${accountId}?timestamp=${nextTimestamp}')">Next Page ➔</button>
        ` : ''}
      </div>
    </div>
  `;
}




