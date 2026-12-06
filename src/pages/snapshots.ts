import { Chart, registerables } from 'chart.js';
import { generateSnapshots, type SnapshotData } from '../api/snapshotGenerator';

Chart.register(...registerables);

const THRESHOLDS = [
  10_000_000, 5_000_000, 1_000_000, 500_000, 250_000, 100_000, 50_000,
  25_000, 10_000, 5_000, 2_500, 1_000, 500, 100, 10, 1, 0.01
];

// Distinct high-contrast palette for Holders Over Time chart (reused across Top/Mid tiers)
const TIME_COLORS = [
  '#e11d48', // Crimson
  '#ea580c', // Orange
  '#eab308', // Gold
  '#10b981', // Emerald
  '#2563eb', // Blue
  '#7c3aed', // Violet
];

// General palette for growth + distribution bars
const BAR_COLORS = [
  '#dc2626', '#e8543a', '#e8943a', '#d97706', '#ca8a04',
  '#b45309', '#0d9488', '#0891b2', '#0284c7', '#2563eb',
  '#4f46e5', '#7c3aed', '#9333ea', '#a855f7', '#ec4899',
  '#f43f5e', '#94a3b8'
];

// Type moved to snapshotGenerator.ts

declare global {
  interface Window {
    __exportCSV: () => void;
    __setChartThresholds: (tier: string) => void;
    __netChangeData: { labels: string[], data: SnapshotData };
    __updateNetChangeTier: (tier: string) => void;
    __runSnapshots: (e?: Event) => void;
    __cancelSnapshots: () => void;
    __fillExampleToken: (tokenId: string) => void;
  }
}

let chartInstances: Chart[] = [];
let snapshotResult: SnapshotData | null = null;
let activeAbortController: AbortController | null = null;

function formatThreshold(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n % 1_000_000 === 0 ? 0 : 1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(n % 1_000 === 0 ? 0 : 1)}K`;
  if (n < 1) return n.toString();
  return n.toLocaleString();
}

function destroyCharts() {
  chartInstances.forEach(c => c.destroy());
  chartInstances = [];
}

export function renderSnapshots(): string {
  destroyCharts();
  snapshotResult = null;

  return `
    <div class="snapshot-page">
      <div class="snapshot-hero">
        <div class="snapshot-hero-glow"></div>
        <h1>Hedera Token Holder <span class="text-gradient">Snapshots</span></h1>
        <p class="snapshot-subtitle">Track how wallet distribution for a token evolves over time. Enter a token ID to begin.</p>
      </div>

      <div class="snapshot-form-card card" style="max-width: 540px; margin: 0 auto; padding: 24px;">
        <form onsubmit="window.__runSnapshots(event)" style="display: flex; gap: 12px; align-items: flex-end;">
          <div class="form-group" style="margin: 0; flex: 1;">
            <label for="snapshot-token-id">Token ID</label>
            <input type="text" id="snapshot-token-id" placeholder="e.g. 0.0.731861" value="" autocomplete="off" />
          </div>
          <div class="form-group" style="margin: 0;">
            <button type="submit" id="snapshot-run-btn" class="btn-snapshot-run">
              <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
              Take Snapshots
            </button>
          </div>
        </form>
        <div class="snapshot-example">
          <span>Try an example:</span>
          <button type="button" class="snapshot-example-btn" onclick="window.__fillExampleToken('0.0.731861')">0.0.731861</button>
          <span style="opacity: 0.7;">(SAUCE)</span>
        </div>
      </div>

      <div id="snapshot-progress" style="display:none; text-align: center; padding: 48px;">
        <div class="loading-screen" style="display: inline-block;">
          <div class="loader-ring" style="margin: 0 auto 16px;"></div>
          <p id="snapshot-progress-text" style="font-weight: 600; font-size: 15px;">Analyzing token...</p>
          <p id="snapshot-progress-subtext" style="color: var(--text-muted); font-size: 13px; margin-top: 8px; font-family: var(--font-mono);">Querying Hedera Mirror Node</p>
          <p style="color: var(--text-muted); font-size: 12px; margin-top: 10px;">This may take a while for tokens with a large number of holders.</p>
          <button type="button" class="btn-snapshot-cancel" onclick="window.__cancelSnapshots()">Cancel</button>
        </div>
      </div>

      <div id="snapshot-results" style="display:none;"></div>
    </div>
  `;
}

function renderResults(data: SnapshotData): string {
  const { token, snapshots } = data;
  if (!snapshots.length) {
    return `<div class="empty-state"><p>No snapshot data returned. Try a different date range.</p></div>`;
  }

  const latest = snapshots[snapshots.length - 1];
  const earliest = snapshots.find(s => (s.holders['0.01'] || 0) > 0) || snapshots[0];

  // Summary cards
  const summaryThresholds = [1, 1000, 10000, 100000, 1000000];
  const summaryCards = summaryThresholds.map(t => {
    const key = t.toString();
    const latestCount = latest.holders[key] || 0;
    return `
      <div class="card summary-card">
        <div class="card-title">Holding ≥ ${formatThreshold(t)} ${token.symbol}</div>
        <div class="card-value">${latestCount.toLocaleString()}</div>
      </div>
    `;
  }).join('');

  return `
    <div class="snapshot-token-header">
      <div>
        <h2>${token.name} <span style="color: var(--text-muted); font-weight: 500;">(${token.symbol})</span></h2>
        <div style="color: var(--text-muted); font-size: 13px; font-weight: 500; margin-top: 4px;">Latest Snapshot · ${latest.date}</div>
      </div>
      <span class="badge badge-neutral">${snapshots.length} snapshots · ${earliest.date} → ${latest.date}</span>
    </div>

    <div class="summary-grid">${summaryCards}</div>

    <div class="grid-2 section">
      <div class="card chart-card">
        <div class="card-header">
          <span class="card-title">Holders Over Time</span>
          <div class="chart-toggles">
            <button class="toggle-btn active" onclick="window.__setChartThresholds('top')">Top Tiers</button>
            <button class="toggle-btn" onclick="window.__setChartThresholds('mid')">Mid Tiers</button>
            <button class="toggle-btn" onclick="window.__setChartThresholds('low')">All Holders</button>
          </div>
        </div>
        <div class="chart-wrapper" style="height: 340px;">
          <canvas id="chart-holders-time"></canvas>
        </div>
      </div>

      <div class="card chart-card">
        <div class="card-header">
          <span class="card-title">Distribution Shift</span>
        </div>
        <div class="chart-wrapper" style="height: 300px;">
          <canvas id="chart-stacked-area"></canvas>
        </div>
        <div id="distribution-legend" style="display: flex; flex-wrap: wrap; gap: 16px; justify-content: center; padding-top: 16px; font-size: 11px; color: #5a5a6e;"></div>
      </div>
    </div>

    <div class="grid-2 section">
      <div class="card chart-card">
        <div class="card-header">
          <span class="card-title">Growth Rate (First Date → Latest Date)</span>
        </div>
        <div class="chart-wrapper" style="height: 340px;">
          <canvas id="chart-growth-rate"></canvas>
        </div>
      </div>

      <div class="card chart-card">
        <div class="card-header">
          <span class="card-title">Current Holder Distribution</span>
        </div>
        <div class="chart-wrapper" style="height: 340px;">
          <canvas id="chart-distribution"></canvas>
        </div>
      </div>
    </div>

    <div class="grid-2 section">
      <div class="card chart-card">
        <div class="card-header">
          <span class="card-title">Gini Concentration Index</span>
        </div>
        <div class="chart-wrapper" style="height: 340px;">
          <canvas id="chart-gini"></canvas>
        </div>
      </div>

      <div class="card chart-card">
        <div class="card-header">
          <span class="card-title">Net Change per Tier</span>
          <div class="chart-toggles">
            <select id="net-change-tier-select" onchange="window.__updateNetChangeTier(this.value)" style="padding: 4px 8px; border-radius: 4px; border: 1px solid var(--border-color); font-family: var(--font-sans); font-size: 12px; background: white; cursor: pointer; outline: none; color: var(--text-main);">
              ${[10000000, 5000000, 1000000, 500000, 250000, 100000, 50000, 10000, 1000, 100, 1, 0.01].map((t, i, arr) => {
                const nextT = i > 0 ? arr[i-1] : null;
                const label = nextT ? `${formatThreshold(t)} – ${formatThreshold(nextT)}` : `≥ ${formatThreshold(t)}`;
                return `<option value="${t}">${label}</option>`;
              }).join('')}
            </select>
          </div>
        </div>
        <div class="chart-wrapper" style="height: 340px;">
          <canvas id="chart-net-change"></canvas>
        </div>
      </div>
    </div>

    <div class="card section">
      <div class="card-header">
        <span class="card-title">Tier Graduation Heatmap (QoQ Growth %)</span>
      </div>
      <div class="heatmap-container" id="chart-heatmap" style="overflow-x: auto; padding-top: 16px;"></div>
    </div>

    <div class="card section">
      <div class="card-header">
        <span class="card-title">Full Data Table</span>
        <button class="btn btn-sm" onclick="window.__exportCSV()">
          <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/></svg>
          Export CSV
        </button>
      </div>
      <div class="table-scroll">
        <table class="data-table snapshot-table">
          <thead>
            <tr>
              <th>Date</th>
              ${THRESHOLDS.map(t => `<th class="text-right">≥${formatThreshold(t)}</th>`).join('')}
            </tr>
          </thead>
          <tbody>
            ${snapshots.map(s => `
              <tr>
                <td style="font-weight: 600; white-space: nowrap;">${s.date}</td>
                ${THRESHOLDS.map(t => {
    const val = s.holders[t.toString()] || 0;
    return `<td class="text-right" style="font-family: var(--font-mono); font-size: 12px;">${val.toLocaleString()}</td>`;
  }).join('')}
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function initCharts(rawData: SnapshotData, visibleData: SnapshotData) {
  destroyCharts();
  const { snapshots } = visibleData;
  const labels = snapshots.map(s => {
    const d = new Date(s.date);
    return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: '2-digit' });
  });

  // --- 1. Holders Over Time (multi-line) ---
  buildTimeChart(labels, visibleData, 'top');

  // --- 2. Stacked Area ---
  buildStackedArea(labels, visibleData);

  // --- 3. Growth Rate Bar ---
  buildGrowthChart(visibleData);

  // --- 4. Current Distribution Horizontal Bar ---
  buildDistributionChart(visibleData);

  // --- 5. Gini Index ---
  buildGiniChart(labels, visibleData);

  // --- 6. Net Change per Tier ---
  window.__netChangeData = { labels, data: rawData };
  buildNetChangeChart(labels, rawData, 10000000); // Default to Top Tier

  // --- 7. Tier Graduation Heatmap ---
  buildHeatmap(rawData);
}

window.__updateNetChangeTier = (tierStr: string) => {
  const { labels, data: rawData } = window.__netChangeData as any;
  buildNetChangeChart(labels, rawData, Number(tierStr));
};

function buildTimeChart(labels: string[], data: SnapshotData, tier: string) {
  const existing = chartInstances.find(c => (c.canvas as HTMLCanvasElement).id === 'chart-holders-time');
  if (existing) {
    existing.destroy();
    chartInstances = chartInstances.filter(c => c !== existing);
  }

  const el = document.getElementById('chart-holders-time') as HTMLCanvasElement;
  if (!el) return;

  let thresholdSlice: number[];
  if (tier === 'top') thresholdSlice = THRESHOLDS.slice(0, 6);       // 10M → 100K
  else if (tier === 'mid') thresholdSlice = THRESHOLDS.slice(6, 12); // 50K → 1K
  else thresholdSlice = [0.01];                                       // Just 0.01

  const datasets = thresholdSlice.map((t, i) => {
    const color = tier === 'low' ? '#2563eb' : TIME_COLORS[i % TIME_COLORS.length];
    return {
      label: `≥ ${formatThreshold(t)}`,
      data: data.snapshots.map(s => s.holders[t.toString()] || 0),
      borderColor: color,
      backgroundColor: color + '18',
      borderWidth: 3,
      tension: 0.35,
      pointRadius: 0,
      pointHoverRadius: 6,
      fill: false,
    };
  });

  const chart = new Chart(el, {
    type: 'line',
    data: { labels, datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: {
          position: 'bottom',
          labels: { color: '#5a5a6e', font: { size: 11, family: 'Inter' }, boxWidth: 12, padding: 16 }
        },
        tooltip: {
          backgroundColor: '#ffffff',
          borderColor: 'rgba(0,0,0,0.1)',
          borderWidth: 1,
          titleColor: '#1a1a1a',
          bodyColor: '#5a5a6e',
          titleFont: { family: 'Inter', weight: 'bold' as const },
          bodyFont: { family: 'Inter' },
          padding: 12,
          callbacks: {
            label: (ctx: any) => `${ctx.dataset.label}: ${ctx.parsed.y.toLocaleString()} wallets`
          }
        }
      },
      scales: {
        x: {
          grid: { color: 'rgba(0,0,0,0.05)' },
          ticks: { color: '#5a5a6e', font: { size: 11, family: 'Inter' } }
        },
        y: {
          grid: { color: 'rgba(0,0,0,0.05)' },
          ticks: {
            color: '#5a5a6e',
            font: { size: 11, family: 'Inter' },
            callback: (v: any) => v >= 1000 ? `${(v / 1000).toFixed(1).replace(/\\.0$/, '')}K` : v
          }
        }
      }
    }
  });
  chartInstances.push(chart);
}

function buildStackedArea(labels: string[], data: SnapshotData) {
  const el = document.getElementById('chart-stacked-area') as HTMLCanvasElement;
  if (!el) return;

  const existing = chartInstances.find(c => (c.canvas as HTMLCanvasElement).id === 'chart-stacked-area');
  if (existing) {
    existing.destroy();
    chartInstances = chartInstances.filter(c => c !== existing);
  }

  // 5 Specific Levels requested by user
  const levels = [
    { id: 'whales', label: 'Whales (≥ 100K)', lower: '100000', upper: null },
    { id: 'mid', label: 'Mid (10K - 100K)', lower: '10000', upper: '100000' },
    { id: 'retail', label: 'Retail (1K - 10K)', lower: '1000', upper: '10000' },
    { id: 'small', label: 'Small (100 - 1K)', lower: '100', upper: '1000' },
    { id: 'micro', label: 'Micro (< 100)', lower: '0.01', upper: '100' }
  ];

  const levelColors = ['#7c3aed', '#3b82f6', '#10b981', '#f59e0b', '#94a3b8'];

  const datasets = levels.map((lvl, i) => {
    return {
      label: lvl.label,
      data: data.snapshots.map(s => {
        const current = s.holders[lvl.lower] || 0;
        const higher = lvl.upper ? (s.holders[lvl.upper] || 0) : 0;
        const absolute = current - higher;
        const total = s.holders['0.01'] || 1;
        return (absolute / total) * 100;
      }),
      backgroundColor: levelColors[i] + 'aa',
      borderColor: levelColors[i],
      borderWidth: 1,
      fill: true,
      pointRadius: 0,
      pointHoverRadius: 4,
    };
  }); // Removed .reverse() so whales are at bottom and micro is at top

  const chart = new Chart(el, {
    type: 'line',
    data: { labels, datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: '#ffffff',
          borderColor: 'rgba(0,0,0,0.1)',
          borderWidth: 1,
          titleColor: '#1a1a1a',
          bodyColor: '#5a5a6e',
          padding: 12,
          callbacks: {
            label: (ctx: any) => {
              const dataset = ctx.chart.data.datasets[ctx.datasetIndex];
              const tIndex = ctx.datasetIndex; // Index matches directly now
              const lvl = levels[tIndex];
              const s = data.snapshots[ctx.dataIndex];
              const current = s.holders[lvl.lower] || 0;
              const higher = lvl.upper ? (s.holders[lvl.upper] || 0) : 0;
              const absolute = current - higher;

              return `${dataset.label}: ${ctx.parsed.y.toFixed(1)}% (${absolute.toLocaleString()} wallets)`;
            }
          }
        }
      },
      scales: {
        x: {
          grid: { color: 'rgba(0,0,0,0.05)' },
          ticks: { color: '#5a5a6e', font: { size: 11, family: 'Inter' } }
        },
        y: {
          stacked: true,
          min: 0,
          max: 100,
          grid: { color: 'rgba(0,0,0,0.05)' },
          ticks: {
            color: '#5a5a6e',
            font: { size: 11, family: 'Inter' },
            callback: (v: any) => `${v}%`
          }
        }
      }
    }
  });
  chartInstances.push(chart);

  // Build custom HTML legend
  const legendContainer = document.getElementById('distribution-legend');
  if (legendContainer) {
    legendContainer.innerHTML = levels.map((lvl, i) => `
      <div style="display: flex; align-items: center; gap: 6px;">
        <div style="width: 12px; height: 12px; border-radius: 2px; background-color: ${levelColors[i]};"></div>
        <span>${lvl.label}</span>
      </div>
    `).join('');
  }
}

function buildGrowthChart(data: SnapshotData) {
  const el = document.getElementById('chart-growth-rate') as HTMLCanvasElement;
  if (!el) return;

  const { snapshots } = data;
  let earliest = snapshots.find(s => (s.holders['0.01'] || 0) > 0) || snapshots[0];
  const latest = snapshots[snapshots.length - 1];

  // xSAUCE staked started mid-Dec 2022, so Dec 1st is mostly empty.
  if (data.token.symbol.toUpperCase() === 'XSAUCE') {
    const override = snapshots.find(s => s.date === '2023-01-01');
    if (override) earliest = override;
  }

  const growthData = THRESHOLDS.map(t => {
    const key = t.toString();
    const first = earliest.holders[key] || 0;
    const last = latest.holders[key] || 0;
    if (first === 0) return last > 0 ? 100 : 0;
    return ((last - first) / first) * 100;
  });

  const colors = growthData.map(g => g >= 0 ? '#16a06a' : '#dc4444');

  const chart = new Chart(el, {
    type: 'bar',
    data: {
      labels: THRESHOLDS.map(t => `≥${formatThreshold(t)}`),
      datasets: [{
        label: 'Growth %',
        data: growthData,
        backgroundColor: colors.map(c => c + '55'),
        borderColor: colors,
        borderWidth: 1,
        borderRadius: 6,
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      indexAxis: 'y',
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: '#ffffff',
          borderColor: 'rgba(0,0,0,0.1)',
          borderWidth: 1,
          titleColor: '#1a1a1a',
          bodyColor: '#5a5a6e',
          padding: 12,
          callbacks: {
            label: (ctx: any) => `${ctx.parsed.x >= 0 ? '+' : ''}${ctx.parsed.x.toFixed(1)}%`
          }
        }
      },
      scales: {
        x: {
          grid: { color: 'rgba(0,0,0,0.05)' },
          ticks: {
            color: '#5a5a6e',
            font: { size: 11, family: 'Inter' },
            callback: (v: any) => `${v}%`
          }
        },
        y: {
          grid: { display: false },
          ticks: { color: '#5a5a6e', font: { size: 10, family: 'Inter' } }
        }
      }
    }
  });
  chartInstances.push(chart);
}

function buildDistributionChart(data: SnapshotData) {
  const el = document.getElementById('chart-distribution') as HTMLCanvasElement;
  if (!el) return;

  const latest = data.snapshots[data.snapshots.length - 1];
  const values = THRESHOLDS.map(t => latest.holders[t.toString()] || 0);

  const chart = new Chart(el, {
    type: 'bar',
    data: {
      labels: THRESHOLDS.map(t => `≥${formatThreshold(t)}`),
      datasets: [{
        label: 'Wallets',
        data: values,
        backgroundColor: BAR_COLORS.map(c => c + '55'),
        borderColor: BAR_COLORS,
        borderWidth: 1,
        borderRadius: 6,
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: '#ffffff',
          borderColor: 'rgba(0,0,0,0.1)',
          borderWidth: 1,
          titleColor: '#1a1a1a',
          bodyColor: '#5a5a6e',
          padding: 12,
          callbacks: {
            label: (ctx: any) => `${ctx.parsed.y.toLocaleString()} wallets`
          }
        }
      },
      scales: {
        x: {
          grid: { display: false },
          ticks: { color: '#5a5a6e', font: { size: 10, family: 'Inter' }, maxRotation: 45 }
        },
        y: {
          grid: { color: 'rgba(0,0,0,0.05)' },
          ticks: {
            color: '#5a5a6e',
            font: { size: 11, family: 'Inter' },
            callback: (v: any) => v >= 1000 ? `${(v / 1000).toFixed(1).replace(/\\.0$/, '')}K` : v
          }
        }
      }
    }
  });
  chartInstances.push(chart);
}

// --- Global handlers ---
window.__fillExampleToken = (tokenId: string) => {
  const input = document.getElementById('snapshot-token-id') as HTMLInputElement | null;
  if (input) {
    input.value = tokenId;
    input.focus();
  }
};

window.__cancelSnapshots = () => {
  if (activeAbortController) {
    activeAbortController.abort();
    activeAbortController = null;
  }
};

window.__runSnapshots = async (e?: Event) => {
  if (e) e.preventDefault();
  const tokenId = (document.getElementById('snapshot-token-id') as HTMLInputElement)?.value.trim();

  if (!tokenId) {
    alert('Please enter a Token ID');
    return;
  }

  // Abort any previous in-flight run
  if (activeAbortController) {
    activeAbortController.abort();
  }
  const controller = new AbortController();
  activeAbortController = controller;

  const progressEl = document.getElementById('snapshot-progress')!;
  const progressTextEl = document.getElementById('snapshot-progress-text')!;
  const progressSubtextEl = document.getElementById('snapshot-progress-subtext')!;
  const resultsEl = document.getElementById('snapshot-results')!;
  const btn = document.getElementById('snapshot-run-btn') as HTMLButtonElement;

  progressEl.style.display = 'block';
  resultsEl.style.display = 'none';
  resultsEl.innerHTML = '';
  btn.disabled = true;
  btn.textContent = 'Running...';

  try {
    const rawData = await generateSnapshots(
      tokenId,
      (text, subtext) => {
        progressTextEl.textContent = text;
        progressSubtextEl.textContent = subtext;
      },
      controller.signal
    );

    const visibleData = rawData;
    snapshotResult = visibleData;

    progressEl.style.display = 'none';
    resultsEl.style.display = 'block';
    resultsEl.innerHTML = `<div class="fade-in">${renderResults(visibleData)}</div>`;

    // Pass BOTH rawData and visibleData to initCharts for baseline calcs
    requestAnimationFrame(() => initCharts(rawData, visibleData));
  } catch (err: any) {
    progressEl.style.display = 'none';
    if (err?.name === 'AbortError') {
      resultsEl.style.display = 'none';
      resultsEl.innerHTML = '';
    } else {
      resultsEl.style.display = 'block';
      resultsEl.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">⚠️</div>
          <p>Error: ${err.message}</p>
          <p style="color: var(--text-muted); font-size: 12px;">Check the developer console for details</p>
        </div>
      `;
    }
  } finally {
    if (activeAbortController === controller) {
      activeAbortController = null;
    }
    btn.disabled = false;
    btn.innerHTML = `
      <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
      Take Snapshots
    `;
  }
};

(window as any).__setChartThresholds = (tier: string) => {
  if (!snapshotResult) return;

  // Update toggle button states
  const buttons = document.querySelectorAll('.chart-toggles .toggle-btn');
  buttons.forEach(btn => btn.classList.remove('active'));
  const labels: Record<string, string> = { top: 'Top Tiers', mid: 'Mid Tiers', low: 'All Holders' };
  buttons.forEach(btn => {
    if (btn.textContent === labels[tier]) btn.classList.add('active');
  });

  const chartLabels = snapshotResult.snapshots.map(s => {
    const d = new Date(s.date);
    return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: '2-digit' });
  });
  buildTimeChart(chartLabels, snapshotResult, tier);
};

(window as any).__exportCSV = () => {
  if (!snapshotResult) return;
  const { token, snapshots } = snapshotResult;

  let csv = `Token Holder Snapshots — ${token.name} (${token.symbol})\n`;
  csv += `Date,${THRESHOLDS.map(t => `>=${formatThreshold(t)}`).join(',')}\n`;
  snapshots.forEach(s => {
    csv += `${s.date},${THRESHOLDS.map(t => s.holders[t.toString()] || 0).join(',')}\n`;
  });

  const blob = new Blob([csv], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${token.symbol}_holder_snapshots.csv`;
  a.click();
  URL.revokeObjectURL(url);
};

// GINI CALCULATION
function buildGiniChart(labels: string[], data: SnapshotData) {
  const existing = chartInstances.find(c => (c.canvas as HTMLCanvasElement).id === 'chart-gini');
  if (existing) {
    existing.destroy();
    chartInstances = chartInstances.filter(c => c !== existing);
  }

  const el = document.getElementById('chart-gini') as HTMLCanvasElement;
  if (!el) return;

  const tiers = [...THRESHOLDS].reverse(); // Smallest to largest: 0.01, 1, 10, ...
  
  const giniData = data.snapshots.map(s => {
    const totalPop = s.holders['0.01'] || 1;
    const totalWealth = s.balances?.['0.01'] || 1;

    let X = [0];
    let Y = [0];

    let cumPop = 0;
    let cumWealth = 0;

    for (let i = 0; i < tiers.length; i++) {
      const t = tiers[i];
      const nextT = i < tiers.length - 1 ? tiers[i+1] : null;
      
      const currentHolders = s.holders[t.toString()] || 0;
      const higherHolders = nextT ? (s.holders[nextT.toString()] || 0) : 0;
      const bracketPop = currentHolders - higherHolders;
      
      const currentWealth = s.balances?.[t.toString()] || 0;
      const higherWealth = nextT ? (s.balances?.[nextT.toString()] || 0) : 0;
      const bracketWealth = currentWealth - higherWealth;

      cumPop += bracketPop;
      cumWealth += bracketWealth;

      X.push(cumPop / totalPop);
      Y.push(cumWealth / totalWealth);
    }

    let G = 0;
    for (let i = 1; i < X.length; i++) {
      G += (X[i] - X[i-1]) * (Y[i] + Y[i-1]);
    }
    return 1 - G;
  });

  const chart = new Chart(el, {
    type: 'line',
    data: {
      labels,
      datasets: [{
        label: 'Gini Concentration Index',
        data: giniData,
        borderColor: '#7c3aed',
        backgroundColor: '#7c3aed20',
        borderWidth: 3,
        tension: 0.4,
        fill: true,
        pointRadius: 0,
        pointHoverRadius: 6,
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: '#ffffff',
          borderColor: 'rgba(0,0,0,0.1)',
          borderWidth: 1,
          titleColor: '#1a1a1a',
          bodyColor: '#5a5a6e',
          padding: 12,
          callbacks: {
            label: (ctx: any) => `Gini Index: ${ctx.parsed.y.toFixed(4)}`
          }
        }
      },
      scales: {
        x: { grid: { color: 'rgba(0,0,0,0.05)' }, ticks: { color: '#5a5a6e', font: { size: 11, family: 'Inter' } } },
        y: { 
          min: 0.5, // Gini is usually very high in crypto
          max: 1.0,
          grid: { color: 'rgba(0,0,0,0.05)' }, 
          ticks: { color: '#5a5a6e', font: { size: 11, family: 'Inter' } } 
        }
      }
    }
  });
  chartInstances.push(chart);
}

// NET CHANGE CHART
function buildNetChangeChart(labels: string[], rawData: SnapshotData, tierValue: number) {
  const existing = chartInstances.find(c => (c.canvas as HTMLCanvasElement).id === 'chart-net-change');
  if (existing) {
    existing.destroy();
    chartInstances = chartInstances.filter(c => c !== existing);
  }

  const el = document.getElementById('chart-net-change') as HTMLCanvasElement;
  if (!el) return;

  const tiers = [10000000, 5000000, 1000000, 500000, 250000, 100000, 50000, 10000, 1000, 100, 1, 0.01];
  const tIndex = tiers.indexOf(tierValue);
  const nextT = tIndex > 0 ? tiers[tIndex - 1] : null;

  const getExclusiveCount = (s: any) => {
     const current = s.holders[tierValue.toString()] || 0;
     const higher = nextT ? (s.holders[nextT.toString()] || 0) : 0;
     return tIndex === 0 ? current : current - higher;
  };

  const deltas: number[] = [];
  const barColors: string[] = [];
  const snapshots = rawData.snapshots;
  const chartLabels = labels.slice(1);

  for (let i = 1; i < snapshots.length; i++) {
    const prev = getExclusiveCount(snapshots[i - 1]);
    const curr = getExclusiveCount(snapshots[i]);
    const diff = curr - prev;
    deltas.push(diff);
    barColors.push(diff >= 0 ? '#10b981' : '#ef4444');
  }

  const chart = new Chart(el, {
    type: 'bar',
    data: {
      labels: chartLabels,
      datasets: [{
        label: 'Net Change',
        data: deltas,
        backgroundColor: barColors,
        borderRadius: 4,
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: '#ffffff',
          borderColor: 'rgba(0,0,0,0.1)',
          borderWidth: 1,
          titleColor: '#1a1a1a',
          bodyColor: '#5a5a6e',
          padding: 12,
          callbacks: {
            label: (ctx: any) => {
              const val = ctx.parsed.y;
              return val >= 0 ? `+${val.toLocaleString()} wallets` : `${val.toLocaleString()} wallets`;
            }
          }
        }
      },
      scales: {
        x: { grid: { display: false }, ticks: { color: '#5a5a6e', font: { size: 11, family: 'Inter' } } },
        y: { 
          grid: { color: 'rgba(0,0,0,0.05)' }, 
          ticks: { color: '#5a5a6e', font: { size: 11, family: 'Inter' } } 
        }
      }
    }
  });
  chartInstances.push(chart);
}

// HEATMAP CHART
function buildHeatmap(rawData: SnapshotData) {
  const container = document.getElementById('chart-heatmap');
  if (!container) return;

  const tiers = [10000000, 5000000, 1000000, 500000, 250000, 100000, 50000, 10000, 1000, 100, 1, 0.01];

  // Sample every 3 snapshots (quarters for monthly data), starting from index 0 as baseline
  const allSnapshots = rawData.snapshots;
  const quarterSnapshots: any[] = [];
  const quarterLabels: string[] = [];

  if (allSnapshots.length < 2) {
    container.innerHTML = `<p style="color: var(--text-muted); font-size: 13px; text-align: center; padding: 24px;">Not enough snapshots to compute growth heatmap.</p>`;
    return;
  }

  const formatShortDate = (dateStr: string) => {
    const d = new Date(dateStr);
    return d.toLocaleDateString('en-GB', { month: 'short', year: '2-digit' });
  };

  const step = allSnapshots.length > 6 ? 3 : 1;
  quarterSnapshots.push(allSnapshots[0]);

  for (let i = step; i < allSnapshots.length; i += step) {
    quarterSnapshots.push(allSnapshots[i]);
    quarterLabels.push(formatShortDate(allSnapshots[i].date));
  }
  // Ensure the latest snapshot is included
  if (quarterSnapshots[quarterSnapshots.length - 1] !== allSnapshots[allSnapshots.length - 1]) {
    quarterSnapshots.push(allSnapshots[allSnapshots.length - 1]);
    quarterLabels.push(formatShortDate(allSnapshots[allSnapshots.length - 1].date));
  }

  // Calculate QoQ percentages
  const matrix: { val: number, text: string }[][] = [];
  let allPercentages: number[] = [];

  for (let tIndex = 0; tIndex < tiers.length; tIndex++) {
    const tierValue = tiers[tIndex];
    const nextT = tIndex > 0 ? tiers[tIndex - 1] : null;
    const row: { val: number, text: string }[] = [];

    const getExclusiveCount = (s: any) => {
      const current = s.holders[tierValue.toString()] || 0;
      const higher = nextT ? (s.holders[nextT.toString()] || 0) : 0;
      return tIndex === 0 ? current : current - higher;
    };

    // Start at 1 because 0 is the baseline
    for (let i = 1; i < quarterSnapshots.length; i++) {
      const prev = getExclusiveCount(quarterSnapshots[i-1]);
      const curr = getExclusiveCount(quarterSnapshots[i]);
      if (prev === 0 && curr === 0) {
        row.push({ val: 0, text: '0%' });
      } else if (prev === 0) {
        row.push({ val: 100, text: 'New' });
        allPercentages.push(100);
      } else {
        const pct = ((curr - prev) / prev) * 100;
        row.push({ val: pct, text: (pct > 0 ? '+' : '') + pct.toFixed(1) + '%' });
        allPercentages.push(pct);
      }
    }
    matrix.push(row);
  }

  // Determine scale
  const maxGrowth = allPercentages.length ? Math.max(...allPercentages) : 10;
  const minGrowth = allPercentages.length ? Math.min(...allPercentages) : -10;

  // Use a capped max so insane outlier growth doesn't wash out everything else
  const displayMax = Math.min(maxGrowth, 50); // Cap at 50% for color scaling
  const displayMin = Math.max(minGrowth, -50);

  const interpolateHex = (hexA: string, hexB: string, t: number) => {
    const a = parseInt(hexA.slice(1), 16);
    const b = parseInt(hexB.slice(1), 16);
    const r = Math.round(((a >> 16) & 255) + (((b >> 16) & 255) - ((a >> 16) & 255)) * t);
    const g = Math.round(((a >> 8) & 255) + (((b >> 8) & 255) - ((a >> 8) & 255)) * t);
    const bl = Math.round((a & 255) + ((b & 255) - (a & 255)) * t);
    return `rgb(${r}, ${g}, ${bl})`;
  };

  const getHeatmapColor = (val: number) => {
    if (val === 0) return '#f8fafc'; // Slate 50 (slightly off-white)
    if (val > 0) {
      const intensity = Math.min(val / displayMax, 1);
      return interpolateHex('#f8fafc', '#15803d', intensity); // Green
    } else {
      const intensity = Math.min(Math.abs(val) / Math.abs(displayMin), 1);
      const adjusted = 0.2 + (intensity * 0.8);
      return interpolateHex('#f8fafc', '#b91c1c', adjusted); // Red
    }
  };

  // Build Grid
  let html = `<div style="display: grid; grid-template-columns: 150px repeat(${quarterLabels.length}, minmax(72px, 1fr)); gap: 3px; font-size: 11px;">`;
  
  // Header row
  html += `<div style="padding: 8px; font-weight: 600; color: #5a5a6e;">Tier</div>`;
  quarterLabels.forEach(l => {
    html += `<div style="padding: 8px 4px; text-align: center; font-weight: 600; color: #5a5a6e; white-space: nowrap;">${l}</div>`;
  });

  // Data rows
  tiers.forEach((tierValue, tIndex) => {
    const nextT = tIndex > 0 ? tiers[tIndex - 1] : null;
    const label = nextT ? `${formatThreshold(tierValue)} – ${formatThreshold(nextT)}` : `≥ ${formatThreshold(tierValue)}`;
    
    html += `<div style="padding: 8px; color: #5a5a6e; display: flex; align-items: center; border-right: 1px solid #e2e8f0;">${label}</div>`;
    
    matrix[tIndex].forEach(cell => {
      const color = getHeatmapColor(cell.val);
      const isDark = Math.abs(cell.val) > (cell.val > 0 ? displayMax * 0.5 : Math.abs(displayMin) * 0.5);
      const textColor = isDark ? '#ffffff' : '#1e293b';
      
      html += `<div class="heatmap-cell" style="background-color: ${color}; color: ${textColor}; padding: 8px 4px; text-align: center; border-radius: 2px; display: flex; align-items: center; justify-content: center; cursor: default; transition: transform 0.1s ease;" title="${label}: ${cell.text}" onmouseover="this.style.transform='scale(1.05)'; this.style.zIndex='10'; this.style.boxShadow='0 2px 4px rgba(0,0,0,0.1)'" onmouseout="this.style.transform='scale(1)'; this.style.zIndex='1'; this.style.boxShadow='none'">${cell.text}</div>`;
    });
  });

  html += `</div>`;
  container.innerHTML = html;
}
