export function formatNumber(n: number, decimals = 2): string {
  if (n === null || n === undefined || isNaN(n)) return '—';
  if (Math.abs(n) >= 1e12) return (n / 1e12).toFixed(decimals) + 'T';
  if (Math.abs(n) >= 1e9) return (n / 1e9).toFixed(decimals) + 'B';
  if (Math.abs(n) >= 1e6) return (n / 1e6).toFixed(decimals) + 'M';
  if (Math.abs(n) >= 1e3) return (n / 1e3).toFixed(decimals) + 'K';
  return n.toFixed(decimals);
}

export function formatNumberExact(n: number): string {
  if (n === null || n === undefined || isNaN(n)) return '—';
  return n.toLocaleString('en-US');
}

export function formatUsd(n: number): string {
  if (n === null || n === undefined || isNaN(n)) return '—';
  if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
  if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(2) + 'M';
  if (Math.abs(n) >= 1e3) return '$' + (n / 1e3).toFixed(2) + 'K';
  
  const absN = Math.abs(n);
  if (absN === 0) return '$0.00';
  if (absN < 0.01) return '$' + n.toFixed(6);
  if (absN < 1) return '$' + n.toFixed(4);
  return '$' + n.toFixed(2);
}

export function formatHbar(tinybar: number): string {
  return formatNumber(tinybar / 1e8);
}

export function formatTokenAmount(amount: number, decimals: number): number {
  return amount / Math.pow(10, decimals);
}

export function formatTimestamp(ts: string): string {
  if (!ts) return '—';
  const seconds = parseFloat(ts);
  const date = new Date(seconds * 1000);
  return date.toLocaleString();
}

export function formatDetailedTimestamp(ts: string): string {
  if (!ts) return '—';
  const seconds = parseFloat(ts);
  const date = new Date(seconds * 1000);
  
  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const month = months[date.getUTCMonth()];
  const day = date.getUTCDate();
  const year = date.getUTCFullYear();
  
  const timeStr = date.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
    timeZone: 'UTC'
  });
  
  return `${month} ${day}, ${year}, ${timeStr} UTC`;
}

export function timeAgo(ts: string): string {
  if (!ts) return '—';
  const seconds = parseFloat(ts);
  const diff = Date.now() / 1000 - seconds;
  if (diff < 60) return `${Math.floor(diff)}s ago`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

export function shortenAccount(id: string): string {
  return id; // Hedera IDs are short enough
}

export function txTypeLabel(name: string): string {
  const map: Record<string, string> = {
    'CRYPTOTRANSFER': 'Transfer',
    'TOKENMINT': 'Mint Tokens',
    'TOKENBURN': 'Burn Tokens',
    'CONTRACTCALL': 'Contract Call',
    'CONTRACTCREATEINSTANCE': 'Create Contract',
    'TOKENCREATION': 'Create Token',
    'TOKENASSOCIATE': 'Token Associate',
    'TOKENDISSOCIATE': 'Token Dissociate',
    'CRYPTOAPPROVEALLOWANCE': 'Approve Allowance',
    'CONSENSUSSUBMITMESSAGE': 'HCS Submit',
    'CRYPTOUPDATEACCOUNT': 'Account Update',
    'CRYPTOCREATEACCOUNT': 'Create Account',
    'CONSENSUSCREATETOPIC': 'Create Topic',
    'SCHEDULECREATE': 'Schedule Create',
    'SCHEDULESIGN': 'Schedule Sign',
    'Wrap HBAR': 'Wrap HBAR',
    'Unwrap HBAR': 'Unwrap HBAR',
  };
  return map[name] || name;
}

export function getBadgeClass(type: string): string {
  return `badge badge-${type}`;
}

export function escapeHtml(str: string): string {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}
