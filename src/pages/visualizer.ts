import * as d3 from 'd3';
import { formatUsd } from '../components/formatters';
import { BLACKLISTED_TOKENS } from '../api/tokens';

interface GraphNode extends d3.SimulationNodeDatum {
  id: string;
  label?: string;
  type?: string;
  isSeed: boolean;
  totalVolume: number; // USD volume
  radius?: number;
  isCluster?: boolean;
  clusterType?: 'inbound' | 'outbound' | 'bidirectional';
  memberNodes?: string[];
  memberCount?: number;
}

interface GraphLink extends d3.SimulationLinkDatum<GraphNode> {
  id: string;
  source: string | GraphNode;
  target: string | GraphNode;
  sourceId: string;
  targetId: string;
  usdValue: number;
  txCount: number;
  tokenLabels: Set<string>;
  isInbound?: boolean;
  isOutbound?: boolean;
}

// Global State
let seedNodes = new Set<string>();
let currentNodes = new Map<string, GraphNode>();
let currentLinks = new Map<string, GraphLink>();
let oldestTimestamp: string | null = null;

let knownAccounts: Record<string, any> = {};
let hbarPrice = 0;
let tokenPriceMap: Record<string, { priceUsd: number; symbol: string; decimals: number }> = {};
let simulation: any = null;
let explodedClusters = new Set<string>();

const MIN_USD_FILTER = 0.02;
const CLUSTER_THRESHOLD = 0.01; // 1% of seed volume

export async function renderVisualizer(params?: string): Promise<string> {
  return `
    <h1 class="page-title">🔗 Wallet <span class="accent">Visualizer</span></h1>
    <p class="page-subtitle">Forensic-grade D3 map of parallel HBAR & HTS flows</p>

    <div class="filter-bar" style="margin-bottom: var(--space-lg); display: flex; gap: 12px; align-items: flex-end;">
      <div class="filter-group">
        <label>Account ID</label>
        <input type="text" id="viz-seed-input" placeholder="0.0.xxxxx" value="${params || ''}"
               style="padding: 8px 14px; background: var(--bg-input); border: 1px solid var(--border-subtle); border-radius: var(--radius-md); color: var(--text-primary); font-family: monospace; font-size: 14px; width: 220px; outline: none;" />
      </div>
      <button class="btn btn-primary" id="viz-explore-btn" onclick="window.__exploreGraph()">🔍 Trace</button>
      <button class="btn" id="viz-clear-btn" onclick="window.__clearGraph()" style="display: none; background: transparent; color: var(--accent-red); border: 1px solid var(--accent-red);">🗑 Clear All</button>
    </div>

    <div id="viz-status" style="color: var(--text-muted); font-size: 13px; margin-bottom: var(--space-md); min-height: 20px;"></div>

    <div class="card" id="viz-container" style="position: relative; overflow: hidden; min-height: 750px; padding: 0; background: radial-gradient(circle at 50% 50%, #111827 0%, #030712 100%);">
      <div style="position: absolute; inset: 0; background-image: radial-gradient(rgba(255,255,255,0.03) 1px, transparent 1px); background-size: 30px 30px; pointer-events: none;"></div>
      
      <svg id="viz-graph" width="100%" height="100%" style="display: block; cursor: grab; min-height: 750px;">
          <defs>
              <filter id="node-glow" x="-50%" y="-50%" width="200%" height="200%">
                <feGaussianBlur stdDeviation="4" result="blur" />
                <feComposite in="SourceGraphic" in2="blur" operator="over" />
              </filter>
          </defs>
      </svg>
      
      <!-- Static Side Panel -->
      <div id="viz-tooltip" style="position: absolute; top: 16px; right: 16px; width: 240px; background: rgba(15, 23, 42, 0.85); border: 1px solid rgba(255,255,255,0.1); border-radius: var(--radius-lg); padding: 20px; color: #fff; backdrop-filter: blur(12px); box-shadow: 0 10px 25px rgba(0,0,0,0.5); z-index: 1000; transition: all 0.2s ease;">
          <div style="color: var(--text-muted); font-size: 13px; text-align: center; margin-top: 40px;">Hover over a node to<br/>inspect on-chain data</div>
      </div>

      <!-- Legend (Top Left) -->
      <div style="position: absolute; top: 16px; left: 16px; z-index: 100; background: rgba(15, 23, 42, 0.7); padding: 12px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.1); font-size: 11px; backdrop-filter: blur(4px);">
         <div style="display: grid; grid-template-columns: auto 1fr; gap: 8px; align-items: center;">
            <div style="width: 10px; height: 10px; border-radius: 50%; background: #818cf8; box-shadow: 0 0 8px #818cf8;"></div> <span>Target Wallet</span>
            <div style="height: 2px; width: 15px; background: #4CBB17;"></div> <span>Outbound (Sending)</span>
            <div style="height: 2px; width: 15px; background: #0086AD;"></div> <span>Inbound (Receiving)</span>
            <div style="height: 2px; width: 15px; background: #EDA02D;"></div> <span>Bidirectional</span>
         </div>
      </div>
    </div>
  `;
}

(window as any).__clearGraph = () => {
    currentNodes.clear();
    currentLinks.clear();
    seedNodes.clear();
    oldestTimestamp = null;
    document.getElementById('viz-clear-btn')!.style.display = 'none';
    document.getElementById('viz-status')!.textContent = 'Graph cleared.';
    d3.select('#viz-graph').selectAll('g').remove();
};

(window as any).__exploreGraph = async () => {
  const seedInput = document.getElementById('viz-seed-input') as HTMLInputElement;
  const statusEl = document.getElementById('viz-status')!;
  const btn = document.getElementById('viz-explore-btn') as HTMLButtonElement;

  const seed = seedInput.value.trim();
  if (!/^0\.0\.\d+$/.test(seed)) {
    statusEl.innerHTML = '<span style="color: var(--accent-red);">⚠️ Enter a valid account ID (0.0.xxxxx)</span>';
    return;
  }

  btn.disabled = true;
  btn.textContent = '⏳ Tracing...';
  
  // Reset for new trace
  currentNodes.clear();
  currentLinks.clear();
  seedNodes.clear();
  oldestTimestamp = null;
  
  document.getElementById('viz-clear-btn')!.style.display = 'inline-block';

  try {
    const { getKnownAccounts, getHbarPriceCached, getSaucerTokens } = await import('../api/client');
    const [known, hbarData, saucerTokens] = await Promise.all([
      getKnownAccounts(),
      getHbarPriceCached().catch(() => ({ price: 0 })),
      getSaucerTokens().catch(() => []),
    ]);

    knownAccounts = known;
    hbarPrice = hbarData.price || 0;
    tokenPriceMap = {};
    for (const t of saucerTokens) {
      tokenPriceMap[t.id] = {
        priceUsd: t.priceUsd || 0,
        symbol: t.symbol || t.id,
        decimals: t.decimals || 0,
      };
    }

    await scanAccountEdges(seed);
    statusEl.textContent = `Graph built: ${currentNodes.size} nodes, ${currentLinks.size} links.`;
    renderD3Graph();
    
  } catch (err) {
    statusEl.innerHTML = `<span style="color: var(--accent-red);">⚠️ Error: ${(err as Error).message}</span>`;
  } finally {
    btn.disabled = false;
    btn.textContent = '🔍 Trace';
  }
};

async function scanAccountEdges(accountId: string, before?: string | null) {
    const { getWalletConnections } = await import('../api/client');
    const numericId = accountId.split('.').pop();
    
    if (!seedNodes.has(accountId)) seedNodes.add(accountId);
    
    const results = await getWalletConnections(accountId, before || undefined);
    
    // Add seed node if not exists
    if (!currentNodes.has(accountId)) {
        currentNodes.set(accountId, {
            id: accountId,
            label: knownAccounts[accountId]?.name,
            type: knownAccounts[accountId]?.type,
            isSeed: true,
            totalVolume: 0
        });
    } else {
        currentNodes.get(accountId)!.isSeed = true;
    }

    const addEdge = (sourceId: string, targetId: string, usdAmount: number, symbol: string, timestamp: string, direction: 'inbound' | 'outbound') => {
        if (usdAmount < MIN_USD_FILTER) return;
        if (sourceId === targetId) return;

        // Track oldest timestamp for pagination
        if (!oldestTimestamp || timestamp < oldestTimestamp) oldestTimestamp = timestamp;

        [sourceId, targetId].forEach(id => {
            if (!currentNodes.has(id)) {
                currentNodes.set(id, {
                    id,
                    label: knownAccounts[id]?.name,
                    type: knownAccounts[id]?.type,
                    isSeed: seedNodes.has(id),
                    totalVolume: 0
                });
            }
        });

        const linkKey = [sourceId, targetId].sort().join('-');
        if (currentLinks.has(linkKey)) {
            const link = currentLinks.get(linkKey)!;
            link.usdValue += usdAmount;
            link.txCount++;
            link.tokenLabels.add(symbol);
            if (direction === 'inbound') (link as any).isInbound = true;
            if (direction === 'outbound') (link as any).isOutbound = true;
        } else {
            currentLinks.set(linkKey, {
                id: linkKey,
                source: sourceId,
                target: targetId,
                sourceId,
                targetId,
                usdValue: usdAmount,
                txCount: 1,
                tokenLabels: new Set([symbol]),
                isInbound: direction === 'inbound',
                isOutbound: direction === 'outbound'
            } as any);
        }
    };

    // Group transfers by consensus_timestamp to identify "transactions"
    const txBundles = new Map<string, { hbar: any[], token: any[] }>();

    results.hbarTransfers.forEach((r: any) => {
        if (!txBundles.has(r.consensus_timestamp)) txBundles.set(r.consensus_timestamp, { hbar: [], token: [] });
        txBundles.get(r.consensus_timestamp)!.hbar.push(r);
    });

    results.tokenTransfers.forEach((r: any) => {
        const tokenId = String(r.token_id).includes('.') ? r.token_id : `0.0.${r.token_id}`;
        if (BLACKLISTED_TOKENS.has(tokenId)) return; // Skip scam tokens

        if (!txBundles.has(r.consensus_timestamp)) txBundles.set(r.consensus_timestamp, { hbar: [], token: [] });
        txBundles.get(r.consensus_timestamp)!.token.push(r);
    });

    // Process Bundles to find connections
    txBundles.forEach((bundle, timestamp) => {
        // HBAR Connections
        if (bundle.hbar.length > 0) {
            const userRow = bundle.hbar.find(r => String(r.entity_id) === numericId);
            const otherHbarRows = bundle.hbar.filter(r => String(r.entity_id) !== numericId);
            
            if (userRow) {
                const direction = userRow.amount < 0 ? 'outbound' : 'inbound';
                // Link user to everyone else in this HBAR tx
                otherHbarRows.forEach(other => {
                    const usdAmt = (Math.abs(other.amount) / 1e8) * hbarPrice;
                    const otherId = String(other.entity_id).includes('.') ? other.entity_id : `0.0.${other.entity_id}`;
                    addEdge(accountId, otherId, usdAmt, 'HBAR', timestamp, direction);
                });
            }
        }

        // Token Connections
        if (bundle.token.length > 0) {
            const userRow = bundle.token.find(r => String(r.account_id) === numericId);
            const otherTokenRows = bundle.token.filter(r => String(r.account_id) !== numericId);

            if (userRow) {
                const direction = userRow.amount < 0 ? 'outbound' : 'inbound';
                // Link user to everyone else in this Token tx
                otherTokenRows.forEach(other => {
                    const tInfo = other.token;
                    const dec = tInfo?.decimals || 8;
                    const tokenId = String(other.token_id).includes('.') ? other.token_id : `0.0.${other.token_id}`;
                    const price = tokenPriceMap[tokenId]?.priceUsd || 0;
                    const sym = tInfo?.symbol || String(other.token_id);
                    const usdAmt = (Math.abs(other.amount) / Math.pow(10, dec)) * price;
                    const otherId = String(other.account_id).includes('.') ? other.account_id : `0.0.${other.account_id}`;
                    addEdge(accountId, otherId, usdAmt, sym, timestamp, direction);
                });
            }
        }
    });

    // Update node volumes for scaling (Recalculate all to avoid double-counting)
    currentNodes.forEach(n => n.totalVolume = 0);
    currentLinks.forEach(l => {
        const s = currentNodes.get(l.sourceId);
        const t = currentNodes.get(l.targetId);
        if (s) s.totalVolume += l.usdValue;
        if (t) t.totalVolume += l.usdValue;
    });
}

function getClusterData() {
    const seedId = Array.from(seedNodes)[0];
    const seedNode = currentNodes.get(seedId);
    if (!seedNode) return { nodes: Array.from(currentNodes.values()), links: Array.from(currentLinks.values()) };

    const seedVol = seedNode.totalVolume;
    const threshold = seedVol * CLUSTER_THRESHOLD;

    const visibleNodes = new Map<string, GraphNode>();
    visibleNodes.set(seedId, seedNode);

    const minorIn: GraphNode[] = [];
    const minorOut: GraphNode[] = [];
    const minorBi: GraphNode[] = [];

    const otherNodes = Array.from(currentNodes.values()).filter(n => n.id !== seedId);
    
    otherNodes.forEach(n => {
        if (n.totalVolume < threshold && !explodedClusters.has(n.id)) {
            // Find direction from link
            const link = Array.from(currentLinks.values()).find(l => l.sourceId === seedId && l.targetId === n.id || l.targetId === seedId && l.sourceId === n.id);
            if (link?.isInbound && link?.isOutbound) minorBi.push(n);
            else if (link?.isInbound) minorIn.push(n);
            else if (link?.isOutbound) minorOut.push(n);
            else visibleNodes.set(n.id, n); // Standard if no direction found
        } else {
            visibleNodes.set(n.id, n);
        }
    });

    const activeLinks: GraphLink[] = [];
    
    // Add clusters
    const addCluster = (members: GraphNode[], type: 'inbound' | 'outbound' | 'bidirectional', label: string) => {
        if (members.length === 0) return;
        if (members.length === 1) {
            visibleNodes.set(members[0].id, members[0]);
            return;
        }

        const clusterId = `cluster-${type}-${seedId}`;
        const totalVol = members.reduce((sum, n) => sum + n.totalVolume, 0);
        
        visibleNodes.set(clusterId, {
            id: clusterId,
            label: `${members.length} ${label}`,
            isSeed: false,
            isCluster: true,
            clusterType: type,
            totalVolume: totalVol,
            memberNodes: members.map(m => m.id),
            memberCount: members.length
        });

        activeLinks.push({
            id: `link-${clusterId}`,
            source: seedId,
            target: clusterId,
            sourceId: seedId,
            targetId: clusterId,
            usdValue: totalVol,
            txCount: members.length,
            tokenLabels: new Set(['Mixed']),
            isInbound: type === 'inbound' || type === 'bidirectional',
            isOutbound: type === 'outbound' || type === 'bidirectional'
        });
    };

    addCluster(minorIn, 'inbound', 'Minor Inbound');
    addCluster(minorOut, 'outbound', 'Minor Outbound');
    addCluster(minorBi, 'bidirectional', 'Minor Bidirectional');

    // Add normal links
    currentLinks.forEach(l => {
        if (visibleNodes.has(l.sourceId) && visibleNodes.has(l.targetId)) {
            activeLinks.push(l);
        }
    });

    return { nodes: Array.from(visibleNodes.values()), links: activeLinks };
}

function renderD3Graph() {
  const container = document.getElementById('viz-container')!;
  const width = container.clientWidth;
  const height = 750;

  d3.select('#viz-graph').selectAll('g').remove();
  const svg = d3.select('#viz-graph')
    .attr('viewBox', [0, 0, width, height]);

  const g = svg.append('g');
  
  // Custom Zoom
  const zoom = d3.zoom<SVGSVGElement, unknown>()
    .scaleExtent([0.1, 8])
    .on('zoom', (event) => g.attr('transform', event.transform));
  svg.call(zoom as any);

  const nodes = getClusterData().nodes;
  const links = getClusterData().links;
  const seedId = Array.from(seedNodes)[0];

  // Pre-assign group types for spatial clustering
  nodes.forEach((n: any) => {
    if (seedNodes.has(n.id)) {
      n.groupType = 'seed';
      // If it's a new seed, give it an anchor if it doesn't have one
      if (typeof n.x === 'undefined') {
          n.x = width / 2 + (Math.random() - 0.5) * 400;
          n.y = height / 2 + (Math.random() - 0.5) * 400;
      }
      return;
    }
    if (n.isCluster) {
      n.groupType = n.clusterType;
      return;
    }
    const link = links.find(l => (l.sourceId === seedId && l.targetId === n.id) || (l.targetId === seedId && l.sourceId === n.id));
    if (link?.isInbound && link?.isOutbound) n.groupType = 'bidirectional';
    else if (link?.isInbound) n.groupType = 'inbound';
    else if (link?.isOutbound) n.groupType = 'outbound';
    else n.groupType = 'unknown';
  });

  const getTargetX = (type: string) => {
    if (type === 'inbound') return width * 0.25;
    if (type === 'outbound') return width * 0.75;
    if (type === 'bidirectional') return width * 0.5;
    return width / 2;
  };

  const getTargetY = (type: string) => {
    if (type === 'inbound') return height * 0.75;
    if (type === 'outbound') return height * 0.75;
    if (type === 'bidirectional') return height * 0.25;
    return height / 2;
  };

  // Radius Scale: Logarithmic based on USD volume
  const radiusScale = d3.scaleSqrt()
    .domain([MIN_USD_FILTER, d3.max(nodes, d => d.totalVolume) || 1000])
    .range([4, 30]);

  // Color Mapping
  const getLinkColor = (d: any) => {
    if (d.isInbound && d.isOutbound) return '#EDA02D'; // Orange (Bi)
    if (d.isInbound) return '#0086AD'; // Cerulean (In)
    if (d.isOutbound) return '#4CBB17'; // Lime Green (Out)
    return 'rgba(148, 163, 184, 0.2)';
  };

  const getNodeColor = (d: GraphNode) => {
    if (seedNodes.has(d.id)) return 'rgba(129, 140, 248, 0.6)'; // Indigo (Seed) with 0.6 Opacity
    return 'rgba(255, 255, 255, 0.05)'; // Frosted Glass Fill
  };

  if (simulation) simulation.stop();

  simulation = d3.forceSimulation(nodes as any)
    .force('link', d3.forceLink(links)
      .id((d: any) => d.id)
      .distance((d: any) => {
          const isBetweenSeeds = seedNodes.has(d.sourceId) && seedNodes.has(d.targetId);
          return isBetweenSeeds ? 400 : 180; // Pushes sub-searches further away
      })
    )
    .force('charge', d3.forceManyBody().strength(-800))
    .force('x', d3.forceX().x((d: any) => {
        if (d.groupType === 'seed') return d.x || width / 2;
        return getTargetX(d.groupType);
    }).strength(0.1))
    .force('y', d3.forceY().y((d: any) => {
        if (d.groupType === 'seed') return d.y || height / 2;
        return getTargetY(d.groupType);
    }).strength(0.1))
    .force('collision', d3.forceCollide().radius((d: any) => radiusScale(d.totalVolume || 0) + 30));

  // Link Rendering: Curved Arcs
  const link = g.append('g')
    .attr('class', 'links')
    .selectAll('path')
    .data(links)
    .join('path')
    .attr('fill', 'none')
    .attr('stroke', (d: any) => getLinkColor(d))
    .attr('stroke-width', (d: any) => Math.log10(d.usdValue + 1) * 0.6 + 0.8)
    .attr('opacity', 0.9);

  // Node Rendering
  const node = g.append('g')
    .attr('class', 'nodes')
    .selectAll('g')
    .data(nodes)
    .join('g')
    .call(d3.drag<SVGGElement, GraphNode>()
      .on('start', (event, d: any) => {
        if (!event.active) simulation.alphaTarget(0.3).restart();
        d.fx = d.x; d.fy = d.y;
      })
      .on('drag', (event, d: any) => {
        d.fx = event.x; d.fy = event.y;
      })
      .on('end', (event, d: any) => {
        if (!event.active) simulation.alphaTarget(0);
        d.fx = null; d.fy = null;
      }) as any)
    .style('cursor', 'pointer');

  node.append('circle')
    .attr('r', (d: any) => radiusScale(d.totalVolume || 0))
    .attr('fill', (d: any) => getNodeColor(d))
    .attr('filter', (d: any) => d.isSeed ? 'url(#node-glow)' : null)
    .attr('stroke', (d: any) => {
        if (d.id === seedId) return '#DEDEDE';
        if (d.isSeed) return '#A9A9A9';
        return 'rgba(255, 255, 255, 0.12)';
    })
    .attr('stroke-width', (d: any) => d.isSeed ? 6 : 2.5);

  node.filter((d: any) => d.isSeed || d.isCluster || d.totalVolume > 10000)
    .append('text')
    .attr('dy', (d: any) => radiusScale(d.totalVolume || 0) + 15)
    .attr('text-anchor', 'middle')
    .attr('fill', '#f8fafc')
    .attr('font-size', '10px')
    .attr('font-weight', '600')
    .text((d: any) => d.label || d.id);

  const tooltip = d3.select('#viz-tooltip');

  node.on('mouseover', (_event, d: any) => {
      node.style('opacity', (o: any) => {
          if (o.id === d.id) return 1;
          const isConnected = links.some(l => (l.sourceId === d.id && l.targetId === o.id) || (l.targetId === d.id && l.sourceId === o.id));
          return isConnected ? 1 : 0.1;
      });
      link.style('opacity', (l: any) => (l.sourceId === d.id || l.targetId === d.id) ? 1.0 : 0.05);
      link.attr('stroke', (l: any) => (l.sourceId === d.id || l.targetId === d.id) ? getLinkColor(l) : 'rgba(148, 163, 184, 0.2)');

      tooltip.style('border-color', 'rgba(255,255,255,0.3)')
        .html(`
          <div style="color: var(--text-muted); font-size: 11px; margin-bottom: 2px; text-transform: uppercase; letter-spacing: 0.05em;">Entity Details</div>
          <div style="font-weight: 700; font-size: 18px; margin-bottom: 4px; color: #fff;">${d.label || 'Unknown Account'}</div>
          <div style="font-family: monospace; color: #94a3b8; font-size: 13px; background: rgba(0,0,0,0.3); padding: 4px 8px; border-radius: 4px; border: 1px solid rgba(255,255,255,0.05); margin-bottom: 12px;">${d.id}</div>
          
          <div style="border-top: 1px solid rgba(255,255,255,0.1); padding-top: 12px; margin-top: 12px;">
            <div style="color: var(--text-muted); font-size: 11px;">${d.isCluster ? 'Aggregate USD Volume' : 'Total USD Volume'}</div>
            <div style="font-size: 20px; font-weight: 800; color: #34d399;">${formatUsd(d.totalVolume)}</div>
          </div>

          <div style="margin-top: 20px; font-size: 11px; padding: 10px; background: rgba(99, 102, 241, 0.1); border-radius: 6px; border: 1px solid rgba(99, 102, 241, 0.2); color: #a5b4fc; text-align: center;">
            ${d.isSeed ? '👆 Double-click to paginate' : (d.isCluster ? '👆 Double-click to expand minor' : '👆 Double-click to expand trace')}
          </div>
        `);
  });

  node.on('mouseout', () => {
      node.style('opacity', 1);
      link.style('opacity', 0.9).attr('stroke', (d: any) => getLinkColor(d));
      // We keep the panel content but dim it or leave it as the last selected
      tooltip.style('border-color', 'rgba(255,255,255,0.1)');
  });

  node.on('dblclick', async (event, d: any) => {
      event.stopPropagation();
      const statusEl = document.getElementById('viz-status')!;
      
      if (d.isCluster && d.memberNodes) {
          statusEl.textContent = `Expanding cluster of ${d.memberCount} nodes...`;
          d.memberNodes.forEach((mid: string) => explodedClusters.add(mid));
          renderD3Graph();
          return;
      }

      if (d.isSeed) {
          statusEl.textContent = `🔦 Paginating historic transactions for ${d.id}...`;
          await scanAccountEdges(d.id, oldestTimestamp);
          statusEl.textContent = `Paginated: ${currentNodes.size} nodes, ${currentLinks.size} links.`;
      } else {
          statusEl.textContent = `Expanding trace for ${d.id}...`;
          await scanAccountEdges(d.id);
          statusEl.textContent = `Expanded trace: ${currentNodes.size} nodes, ${currentLinks.size} links.`;
      }
      renderD3Graph();
  });

  simulation.on('tick', () => {
    link.attr('d', (d: any) => {
        const dx = d.target.x - d.source.x,
              dy = d.target.y - d.source.y,
              dr0 = Math.sqrt(dx * dx + dy * dy);
        
        if (dr0 === 0) return '';
        
        const getOffset = (node: any) => {
            if (node.isSeed) return radiusScale(node.totalVolume || 0); // All Seeds -> Mid-border
            return 0; // Others -> Center
        };

        const rSource = getOffset(d.source);
        const rTarget = getOffset(d.target);
        
        const offsetX = (dx / dr0);
        const offsetY = (dy / dr0);
        
        const startX = d.source.x + offsetX * rSource;
        const startY = d.source.y + offsetY * rSource;
        const endX = d.target.x - offsetX * rTarget;
        const endY = d.target.y - offsetY * rTarget;
        
        const dr = dr0 * 1.5;
        return `M${startX},${startY}A${dr},${dr} 0 0,1 ${endX},${endY}`;
    });

    node.attr('transform', (d: any) => `translate(${d.x},${d.y})`);
  });
}
