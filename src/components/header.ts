import { navigateTo } from '../main';

export function renderHeader(currentPage: string) {
  const pages = [
    { id: 'dashboard', label: 'Dashboard' },
    { id: 'account', label: 'Explorer' },
    { id: 'tokens', label: 'Tokens' },
    { id: 'transactions', label: 'Transactions' },
    { id: 'whales', label: 'Whales' },
    { id: 'defi', label: 'DeFi' },
    { id: 'visualizer', label: 'Graph' },
  ];

  return `
    <div class="site-header">
      <div class="header-logo" onclick="window.__navigate('dashboard')">
        <div class="logo-icon">H</div>
        <span class="logo-text">Hedera Intel</span>
      </div>
      <div class="global-search">
      <span class="search-icon"><svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg></span>
        <input type="text" id="global-search-input" placeholder="Search ID (Account, Token, Contract)..." 
               onkeydown="if(event.key==='Enter') window.__searchSmart(this.value)" />
      </div>
      <nav class="header-nav">
        ${pages.map(p => `
          <button class="nav-btn ${currentPage === p.id ? 'active' : ''}" 
                  onclick="window.__navigate('${p.id}')">${p.label}</button>
        `).join('')}
      </nav>
    </div>
  `;
}

// Global functions for onclick handlers
(window as any).__navigate = (page: string, params?: string) => {
  navigateTo(page, params);
};

(window as any).__searchGlobal = (value: string) => {
  (window as any).__searchSmart(value);
};
