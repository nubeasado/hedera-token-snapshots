# Hedera Token Holder Snapshots

**Live Demo: https://token-snapshot.netlify.app/**

A serverless, client-side web application that tracks and visualizes the historical wallet distribution for any token on the Hedera network. 

## Features

- **100% Serverless**: No backend or API keys required. Fetches historical balance data directly from the public Hedera Mirror Node. Takes a bit longer, but means anyone can use it! 
- **Dynamic Snapshots**: Automatically determines the interval (Daily, Weekly, or Monthly) to fetch data based on the token's creation date.
- **Deep Analytics**: Tracks token holders across 17 different balance thresholds (from `≥0.01` to `≥10M`).
- **Interactive Visualizations**: View comprehensive charts including:
  - Holders Over Time (Top Tiers, Mid Tiers, and All Holders)
  - Distribution Shift (Stacked area representing Wallets by Size)
  - Growth Rate vs Baseline
  - Current Holder Distribution
  - Gini Concentration Index (Wealth Inequality tracker over time)
  - Net Change per Tier
  - Tier Graduation Heatmap (QoQ Growth %)
- **CSV Exports**: Export the raw snapshot data cleanly directly from the browser.

## Tech Stack
- Frontend Framework: Vanilla JS / TypeScript + Vite
- Charting: Chart.js
- Data Source: Public Hedera Mirror Node REST API (`https://mainnet.mirrornode.hedera.com`)

## How to Run Locally

1. **Install dependencies**:
   ```bash
   npm install
   ```

2. **Run the development server**:
   ```bash
   npm run dev
   ```

3. **Build for production**:
   ```bash
   npm run build
   ```

Since this tool uses no API keys, you can host the generated `dist` folder on any static hosting provider like GitHub Pages, Netlify, or Vercel.

## How it Works
When a user enters a token ID (e.g., `0.0.731861`), the tool first checks `localStorage` and any bundled static baseline JSON in `public/data/` so repeat runs and example tokens only need to fetch newly elapsed dates. For any missing dates, it queries the Mirror Node for the token's `created_timestamp` and builds an array of historical timestamps (daily, weekly, or monthly) leading up to today.

For each timestamp, the application paginates through `/api/v1/tokens/{tokenId}/balances` with `account.balance=gt:0` to skip zero-balance associated accounts server-side, organizing balances into 17 bracket thresholds. Snapshot dates are fetched with bounded concurrency behind a shared client-side rate limiter (with `429` backoff and cancel support) to stay well within public Mirror Node limits while streaming live progress to the UI.
