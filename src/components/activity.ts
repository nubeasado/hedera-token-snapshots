import { formatNumber, formatTimestamp, timeAgo, formatTokenAmount, formatUsd, txTypeLabel } from './formatters';



export interface ActivityMovement {
  symbol: string;
  amount: number;
  icon: string;
  usdValue: number;
  isNft?: boolean;
  serialNumber?: number;
  tokenId?: string;
}

export interface ActivitySummary {
  transactionId: string;
  consensusTimestamp: string;
  name: string; // The "Type" column (e.g. Swap, Supply Liquidity)
  fromId: string; // Initiator / Sender
  toId: string;   // Recipient / Protocol
  movements: ActivityMovement[];
  totalUsd: number;
  result: string;
  targetId: string; // Key contract or account involved for fallback
}


/**
 * Groups raw mirror node transactions by ID.
 * Returns an array of groups, each containing all nonces of that transaction.
 */
export function groupTransactions(transactions: any[]): any[][] {
  const groups: Map<string, any[]> = new Map();
  (transactions || []).forEach(tx => {
    const id = tx.transaction_id;
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id)!.push(tx);
  });
  return Array.from(groups.values());
}

/**
 * Summarizes a grouped transaction for a specific account.
 */
export function summarizeActivity(group: any[], accountId: string, priceMap: any, known: any = {}): ActivitySummary {
  // Find the root transaction (nonce 0). If not found, fallback to group[0].
  const rootTx = group.find(g => g.nonce === 0) || group[0];
  const hbarPrice = priceMap['0.0.1456986']?.priceUsd || 0;
  
  const movements: ActivityMovement[] = [];
  const WHBAR = '0.0.1456986';
  
  // === INFRASTRUCTURE FILTER ===
  // Used to exclude system/fee accounts from entity resolution
  const isInfrastructure = (id: string): boolean => {
    const num = parseInt(id.split('.')[2]);
    if (num >= 3 && num <= 34) return true; // Consensus nodes
    if (['0.0.800', '0.0.801', '0.0.802', '0.0.98'].includes(id)) return true;
    const knownType = known[id]?.type;
    if (knownType === 'network' || knownType === 'consensus-node') return true;
    return false;
  };

  // === AGGREGATE HBAR FLOWS ===
  let netHbarChange = 0;
  let stakingRewards = 0;
  let networkFees = 0;

  group.forEach(g => {
    if (g.transaction_id.startsWith(accountId)) {
      networkFees += (g.charged_tx_fee || 0);
    }
    (g.staking_reward_transfers || [])
      .filter((rt: any) => rt.account === accountId)
      .forEach((rt: any) => { stakingRewards += rt.amount; });
    (g.transfers || [])
      .filter((tr: any) => tr.account === accountId)
      .forEach((tr: any) => { netHbarChange += tr.amount; });
  });

  const intentionalHbar = netHbarChange + networkFees - stakingRewards;

  // === AGGREGATE TOKEN FLOWS ===
  const tokenFlows: Record<string, number> = {};
  group.forEach(g => {
    (g.token_transfers || [])
      .filter((tt: any) => tt.account === accountId)
      .forEach((tt: any) => {
        tokenFlows[tt.token_id] = (tokenFlows[tt.token_id] || 0) + tt.amount;
      });
  });

  // === SCAN FOR KNOWN CONTRACTS & DEX INTERACTION ===
  let targetId = rootTx.entity_id || '';

  let isV2PM = false;
  let isRouter = false;
  let isMasterChefV1 = false;
  let isMotherShip = false;
  let isIchi = false;
  let isHPStaking = false;
  let hasWrapUnwrap = false;
  let isDexInteraction = false;  // Registry-driven DEX detection
  let dexProtocolName = '';      // Name of the DEX protocol for "To" display

  // Helper: check if an ID is a known DEX/pool/router
  const isDexAddress = (id: string): boolean => {
    const t = known[id]?.type;
    return !!(t && (t.includes('pool') || t.includes('router') || t === 'saucer'));
  };

  group.forEach(g => {
    const eid = g.entity_id;

    // Specific SaucerSwap contract detection (keep for precise V2PM/MasterChef/Mothership classification)
    if (eid === '0.0.4053945') isV2PM = true;
    if (eid === '0.0.3949434' || eid === '0.0.3045981' || eid === '0.0.6755814') isRouter = true;
    if (eid === '0.0.1077627') isMasterChefV1 = true;
    if (eid === '0.0.1460199') isMotherShip = true;
    
    // Check for WHBAR Mint/Burn (Wrap/Unwrap)
    if ((g.name === 'TOKENMINT' || g.name === 'TOKENBURN') && g.entity_id === WHBAR) {
      hasWrapUnwrap = true;
    }

    // Registry-based detection for ICHI, HashPack staking
    const isIchiAddr = (id: string) => known[id]?.type === 'ichi' || known[id]?.type === 'ichi-guard';
    const isHPStakingAddr = (id: string) => known[id]?.type === 'hashpack-staking' || known[id]?.type === 'hashpack-xtoken';

    if (eid && isIchiAddr(eid)) isIchi = true;
    if (eid && isHPStakingAddr(eid)) isHPStaking = true;

    // Registry-based DEX detection — check entity_id AND transfer participants
    if (eid && isDexAddress(eid)) {
      isDexInteraction = true;
      if (!dexProtocolName) dexProtocolName = known[eid]?.name || '';
    }

    (g.transfers || []).forEach((tr: any) => {
      if (isIchiAddr(tr.account)) isIchi = true;
      if (isHPStakingAddr(tr.account)) isHPStaking = true;
      if (isDexAddress(tr.account)) {
        isDexInteraction = true;
        if (!dexProtocolName) dexProtocolName = known[tr.account]?.name || '';
      }
    });

    (g.token_transfers || []).forEach((tr: any) => {
      if (isDexAddress(tr.account)) {
        isDexInteraction = true;
        if (!dexProtocolName) dexProtocolName = known[tr.account]?.name || '';
      }
    });

    if (eid && !targetId) targetId = eid;
  });

  // If any specific SaucerSwap contract matched, it's also a DEX interaction
  if (isV2PM || isRouter || isMasterChefV1 || isMotherShip) isDexInteraction = true;

  // === FILTER WHBAR FROM TOKEN FLOWS WHEN INTERNAL (wrap/unwrap as part of swap) ===
  // Only show WHBAR as a movement when it's a standalone Wrap/Unwrap action
  if (hasWrapUnwrap && isDexInteraction) {
    delete tokenFlows[WHBAR];
  }

  // === BUILD MOVEMENTS ===
  // 1. Intentional HBAR
  if (Math.abs(intentionalHbar) > 100000) { // Dust threshold (0.001 HBAR)
    movements.push({
      symbol: 'HBAR',
      amount: intentionalHbar / 1e8,
      icon: priceMap[WHBAR]?.icon || '',
      usdValue: (intentionalHbar / 1e8) * hbarPrice
    });
  }

  // 2. Staking Rewards
  if (stakingRewards > 0) {
    movements.push({
      symbol: 'HBAR (Staking Reward)',
      amount: stakingRewards / 1e8,
      icon: priceMap[WHBAR]?.icon || '',
      usdValue: (stakingRewards / 1e8) * hbarPrice
    });
  }

  // 3. Network Fees
  if (networkFees > 0) {
    movements.push({
      symbol: 'HBAR (Network Fee)',
      amount: -networkFees / 1e8,
      icon: priceMap[WHBAR]?.icon || '',
      usdValue: (-networkFees / 1e8) * hbarPrice
    });
  }

  // 4. Token movements
  Object.entries(tokenFlows).forEach(([tid, amount]) => {
    if (amount === 0) return;
    const info = priceMap[tid];
    const decimals = info?.decimals || 0;
    const formattedAmt = formatTokenAmount(amount, decimals);
    movements.push({
      symbol: info?.symbol || tid,
      amount: formattedAmt,
      icon: info?.icon || '',
      usdValue: info ? formattedAmt * info.priceUsd : 0
    });
  });

  // === NFT FLOW DETECTION ===
  let nftsReceived = 0;
  let nftsSent = 0;
  const nftFlows: { tokenId: string; serial: number; direction: 'in' | 'out' }[] = [];
  group.forEach(g => {
    (g.nft_transfers || []).forEach((nt: any) => {
      if (nt.receiver_account_id === accountId) {
        nftsReceived++;
        nftFlows.push({ tokenId: nt.token_id, serial: nt.serial_number, direction: 'in' });
      }
      if (nt.sender_account_id === accountId) {
        nftsSent++;
        nftFlows.push({ tokenId: nt.token_id, serial: nt.serial_number, direction: 'out' });
      }
    });
  });

  nftFlows.forEach(nf => {
    const info = known[nf.tokenId];
    movements.push({
      symbol: info ? info.name : `NFT (${nf.tokenId})`,
      amount: nf.direction === 'in' ? 1 : -1,
      icon: '',
      usdValue: 0,
      isNft: true,
      serialNumber: nf.serial,
      tokenId: nf.tokenId
    });
  });

  // === CLASSIFICATION ===
  // Separate intentional movements from operational noise (fees, staking rewards)
  const intentionalMovements = movements.filter(m =>
    !m.symbol.includes('Network Fee') && !m.symbol.includes('Staking Reward')
  );
  const sents = intentionalMovements.filter(m => m.amount < 0);
  const recvs = intentionalMovements.filter(m => m.amount > 0);

  let name = rootTx.name === 'CONTRACTCALL' ? 'Contract Call' : rootTx.name;

  // --- Phase 4: Explicit operation types (checked FIRST before DEX heuristics) ---
  const opMap: Record<string, string> = {
    'TOKENASSOCIATE': 'Token Associate',
    'TOKENDISSOCIATE': 'Token Dissociate',
    'CRYPTOAPPROVEALLOWANCE': 'Approve Allowance',
    'CRYPTOUPDATEACCOUNT': 'Update Account',
    'CRYPTOCREATEACCOUNT': 'Account Create',
    'CONSENSUSCREATETOPIC': 'Create Topic',
    'CONSENSUSSUBMITMESSAGE': 'Submit Message',
    'SCHEDULECREATE': 'Schedule Create',
    'SCHEDULESIGN': 'Schedule Sign',
  };

  if (opMap[rootTx.name]) {
    name = opMap[rootTx.name];
  }
  // --- Phase 3: DEX-aware classification (only if not already classified as an operation) ---
  // SPECIFIC protocol handlers first (they also set isDexInteraction, so must come before generic DEX)
  else if (isV2PM) {
    if (nftsReceived > 0) name = 'Create Position V2';
    else if (nftsSent > 0) name = 'Close Position V2';
    else if (sents.length >= 1 && recvs.length === 0) name = 'Supply Liquidity V2';
    else if (sents.length === 0 && recvs.length >= 1) name = 'Withdraw Liquidity V2';
    else if (sents.length >= 1 && recvs.length >= 1) name = 'Swap';
  } else if (isMasterChefV1) {
    const isLPFlow = intentionalMovements.some(m => m.symbol !== 'HBAR' && m.symbol !== 'SAUCE');
    if (isLPFlow) {
      if (sents.some(m => m.symbol !== 'HBAR' && m.symbol !== 'SAUCE')) name = 'Stake V1 Farm';
      else name = 'Unstake V1 Farm';
    } else {
      name = 'Harvest V1 Farm';
    }
  } else if (isMotherShip) {
    const isXSAUCE = intentionalMovements.some(m => m.symbol === 'xSAUCE');
    if (isXSAUCE && sents.some(m => m.symbol === 'SAUCE')) name = 'Single-Sided Stake';
    else if (isXSAUCE) name = 'Single-Sided Unstake';
    else name = 'Single-Sided Staking';
  } else if (isHPStaking) {
    const isPACK = (m: any) => m.symbol === 'PACK' || m.symbol === '0.0.4794920';
    const isXPACK = (m: any) => m.symbol === 'xPACK' || m.symbol === '0.0.7243470';
    if (intentionalMovements.some(isPACK) && intentionalMovements.some(isXPACK)) {
      if (sents.some(isPACK)) name = 'Stake PACK';
      else if (recvs.some(isPACK)) name = 'Unstake PACK';
    } else {
      name = 'HashPack Staking';
    }
  } else if (isIchi) {
    const tokenSents = sents.filter(m => m.symbol !== 'HBAR');
    const tokenRecvs = recvs.filter(m => m.symbol !== 'HBAR');
    if (tokenSents.length > 0) name = 'Supply to ICHI Vault';
    else if (tokenRecvs.length > 0) name = 'Unsupply from ICHI Vault';
    else name = 'Approve ICHI Vault';
  }
  // GENERIC DEX detection (SilkSuite, unknown routers, etc.)
  else if (isRouter || (isDexInteraction && rootTx.name === 'CONTRACTCALL')) {
    if (sents.length >= 1 && recvs.length >= 1) name = 'Swap';
    else if (sents.length >= 2 && recvs.length >= 1) name = 'Supply Liquidity V1';
    else if (sents.length === 1 && recvs.length >= 2) name = 'Withdraw Liquidity V1';
    else if (recvs.length >= 1 && sents.length === 0 && hasWrapUnwrap) name = 'Swap';
    else if (sents.length >= 1 && recvs.length === 0) name = 'Transfer';
    else if (sents.length === 0 && recvs.length >= 1) name = 'Transfer';
  }
  // --- Standalone Wrap/Unwrap (no DEX interaction — user explicitly wrapping/unwrapping) ---
  else if (hasWrapUnwrap && !isDexInteraction) {
    name = recvs.some(m => m.symbol === 'HBAR') ? 'Unwrap HBAR' : 'Wrap HBAR';
  }
  // --- Mint/Burn ---
  else if (rootTx.name === 'TOKENMINT') {
    name = 'Mint Tokens';
  } else if (rootTx.name === 'TOKENBURN') {
    name = 'Burn Tokens';
  }
  // --- Transfer fallback ---
  else if (name === 'CRYPTOTRANSFER' || name === 'Contract Call') {
    name = 'Transfer';
  }

  // LAST RESORT: Pure staking reward claim
  if (stakingRewards > 0 && Math.abs(intentionalHbar) < 100000 && Object.keys(tokenFlows).length === 0) {
    name = 'Claim Staking Reward';
  }

  // === USD TOTAL ===
  let totalUsd = 0;
  if (name === 'Swap') {
    const sentUsd = movements.filter(m => m.amount < 0 && !m.symbol.includes('Network Fee')).reduce((sum, m) => sum + Math.abs(m.usdValue), 0);
    const recvUsd = movements.filter(m => m.amount > 0 && !m.symbol.includes('Staking Reward')).reduce((sum, m) => sum + Math.abs(m.usdValue), 0);
    totalUsd = Math.max(sentUsd, recvUsd);
  } else {
    totalUsd = movements.reduce((sum, m) => sum + Math.abs(m.usdValue), 0);
  }

  // === ENTITY RESOLUTION (runs for ALL transaction types) ===
  let fromId = rootTx.transaction_id.split('-')[0]; // Default: payer
  let toId = '';

  // For DeFi transactions, show the protocol as "To"
  if (isDexInteraction && name !== 'Transfer') {
    fromId = accountId;
    // Prefer router contract, then any known protocol entity
    const routerIds = ['0.0.3949434', '0.0.3045981', '0.0.6755814']; // SaucerSwap routers
    let bestTarget = '';
    for (const g of group) {
      const eid = g.entity_id;
      if (!eid) continue;
      if (routerIds.includes(eid)) { bestTarget = eid; break; }
      if (known[eid]?.type?.includes('pool') && !bestTarget) bestTarget = eid;
      if (known[eid] && !bestTarget) bestTarget = eid;
    }
    toId = bestTarget || targetId;
  }
  // For all other transaction types, resolve meaningful From/To from transfer flows
  else {
    const allSents: any[] = [];
    const allRecvs: any[] = [];

    group.forEach(g => {
      (g.transfers || []).forEach((tr: any) => {
        const trExt = { ...tr, isToken: false };
        if (tr.amount < 0) allSents.push(trExt);
        if (tr.amount > 0) allRecvs.push(trExt);
      });
      (g.token_transfers || []).forEach((tr: any) => {
        const trExt = { ...tr, isToken: true };
        if (tr.amount < 0) allSents.push(trExt);
        if (tr.amount > 0) allRecvs.push(trExt);
      });
    });

    // Determine directionality based on whether the user is a net sender or receiver
    // in this transaction (using intentional movements, not raw flows)
    const userIsSender = sents.length > 0 && sents.length >= recvs.length;
    const userIsReceiver = recvs.length > 0 && !userIsSender;
    const payer = rootTx.transaction_id.split('-')[0];
    const userIsPayer = payer === accountId;

    // Find best counterparty sender (non-infra, non-self, non-DEX)
    const counterpartySenders = allSents
      .filter(s => s.account !== accountId && !isInfrastructure(s.account))
      .sort((a, b) => {
        if (a.isToken && !b.isToken) return -1;
        if (!a.isToken && b.isToken) return 1;
        return a.amount - b.amount; // Most negative first
      });

    // Find best counterparty receiver (non-infra, non-self, non-DEX)
    const counterpartyReceivers = allRecvs
      .filter(r => r.account !== accountId && !isInfrastructure(r.account) && !isDexAddress(r.account))
      .sort((a, b) => {
        if (a.isToken && !b.isToken) return -1;
        if (!a.isToken && b.isToken) return 1;
        return b.amount - a.amount; // Largest first
      });

    const bestSender = counterpartySenders[0]?.account || '';
    const bestReceiver = counterpartyReceivers[0]?.account || '';

    if (userIsPayer || userIsSender) {
      // User initiated this — From = user, To = counterparty receiver
      fromId = accountId;
      toId = bestReceiver || bestSender || targetId;
    } else if (userIsReceiver || bestSender) {
      // Someone sent to user — From = counterparty sender, To = user
      fromId = bestSender || payer;
      toId = accountId;
    } else {
      // Fallback
      fromId = payer;
      toId = bestReceiver || targetId;
    }
  }

  // Fallback: if toId is still empty, use targetId or entity_id
  if (!toId) toId = targetId || rootTx.entity_id || '';

  return {
    transactionId: rootTx.transaction_id,
    consensusTimestamp: rootTx.consensus_timestamp,
    name,
    fromId,
    toId,
    movements,
    totalUsd,
    result: rootTx.result,
    targetId
  };
}



/**
 * Renders a compact entity badge (From/To).
 */
function renderEntity(id: string, known: any): string {
  if (!id) return '<span style="color: var(--text-muted);">—</span>';
  if (id === '0.0.98') return '<span style="color: var(--text-muted);">Fee Collector</span>';
  
  const data = known[id];
  const name = data ? data.name : '';
  const display = name ? `${name}: ${id}` : id;

  return `
    <span class="entity-link" onclick="event.stopPropagation(); window.__navigate('account', '${id}')">
      ${display}
    </span>
  `;
}




/**
 * Renders a single activity row HTML.
 */
export function renderActivityRow(summary: ActivitySummary, known: any, isDateMode: boolean, showToColumn = true): string {
  const { consensusTimestamp, movements, fromId, toId } = summary;

  const timeStrAbs = formatTimestamp(consensusTimestamp);
  const timeStrRel = timeAgo(consensusTimestamp);

  // Map summary name to specific color classes
  const badgeClassMap: Record<string, string> = {
    // Standard Flows
    'Swap': 'swap',
    'Transfer': 'transfer',
    'Mint Tokens': 'mint',
    'Burn Tokens': 'burn',

    // DEX & Staking
    'Single-Sided Stake': 'single-stake',
    'Single-Sided Unstake': 'single-stake',
    'Single-Sided Staking': 'single-stake',
    'Stake PACK': 'single-stake',
    'Unstake PACK': 'single-stake',
    'Supply Liquidity V1': 'v1-staking',
    'Withdraw Liquidity V1': 'v1-staking',
    'Stake V1 Farm': 'v1-staking',
    'Unstake V1 Farm': 'v1-staking',
    'Harvest V1 Farm': 'v1-staking',
    'Supply Liquidity V2': 'v2-staking',
    'Withdraw Liquidity V2': 'v2-staking',
    'Create Position V2': 'v2-staking',
    'Close Position V2': 'v2-staking',

    // Vaults & Wallets
    'Supply to ICHI Vault': 'ichi',
    'Unsupply from ICHI Vault': 'ichi',
    'Approve ICHI Vault': 'ichi',

    // Operational
    'Approve Allowance': 'admin',
    'Token Associate': 'setup',
    'Token Dissociate': 'setup',
    'Account Create': 'onboard',

    // Neutral Fallbacks
    'Contract Call': 'neutral',
    'Update Account': 'neutral',
    'Submit Message': 'neutral',
  };

  const customAction = badgeClassMap[summary.name];
  const badgeCls = customAction || (summary.name === 'Transfer' || summary.name === 'Approve Allowance' || summary.name === 'Token Associate' || summary.name === 'Token Dissociate' ? 'exchange' : 'defi');

  return `
    <tr style="cursor: default;">
      <td class="tx-time-cell" data-abs="${timeStrAbs}" data-rel="${timeStrRel}">
        <span class="time-link" onclick="window.open('https://hashscan.io/mainnet/transaction/${summary.consensusTimestamp}', '_blank')">
          ${isDateMode ? timeStrAbs : timeStrRel}
        </span>
      </td>
      <td>
        <span class="badge badge-${badgeCls}" style="font-size: 10px;">
          ${txTypeLabel(summary.name)}
        </span>
      </td>
      <td>
        ${renderEntity(fromId, known)}
      </td>
      ${showToColumn ? `<td>${renderEntity(toId, known)}</td>` : ''}
      <td>
          ${movements.map(m => {
            if (m.isNft) {
              return `
                <div class="activity-item">
                  <span class="${m.amount < 0 ? 'sentiment-sent' : 'sentiment-received'}" style="font-weight: 600;">
                     ${m.amount < 0 ? 'Sent' : 'Received'}
                  </span>
                  <div class="activity-token-icon" style="font-size: 14px; background: transparent;">🖼️</div>
                  <span style="font-weight: 500;">
                    <a href="https://hashscan.io/mainnet/token/${m.tokenId}" target="_blank" style="text-decoration: none; color: inherit;" title="Token ID: ${m.tokenId}">${m.symbol}</a>
                    <span style="color: var(--text-muted); font-family: var(--font-mono); font-size: 11px;">#${m.serialNumber}</span>
                  </span>
                </div>
              `;
            }

            if (m.symbol.includes('Network Fee')) {
              return `
                <div class="activity-item">
                  <span class="sentiment-sent" style="font-weight: 600;">
                    ${formatNumber(m.amount)}
                  </span>
                  ${m.icon ? `<img src="${m.icon}" class="activity-token-icon" />` : '<div class="activity-token-icon"></div>'}
                  <span style="font-weight: 500;">HBAR (Network Fee)</span>
                </div>
              `;
            }
            return `
              <div class="activity-item">
                <span class="${m.amount < 0 ? 'sentiment-sent' : 'sentiment-received'}" style="font-weight: 600;">
                  ${m.amount < 0 ? '-' : '+'} ${formatNumber(Math.abs(m.amount))}
                </span>
                ${m.icon ? `<img src="${m.icon}" class="activity-token-icon" />` : '<div class="activity-token-icon"></div>'}
                <span style="font-weight: 500;">${m.symbol}</span>
              </div>
            `;
          }).join('')}
        </div>
      </td>
      <td class="text-right" style="font-weight: 600;">
        ${summary.totalUsd > 0.0001 ? formatUsd(summary.totalUsd) : '—'} 
      </td>
    </tr>
  `;
}

