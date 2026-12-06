# Hedera Token Holder Snapshots

**Live Demo: https://token-snapshot.netlify.app/**

A serverless, client-side web application that tracks and visualizes the historical wallet distribution for any token on the Hedera network. 

## Features

- **100% Serverless**: No backend or API keys required. Fetches historical balance data directly from the public Hedera Mirror Node. Takes a bit longer, but means anyone can use it! 
- **Dynamic Snapshots**: Automatically determines the interval (Daily, Weekly, or Monthly) to fetch data based on the token's creation date.
- **Deep Analytics**: Tracks token holders across 17 different balance thresholds (from `≥0.01` to `≥10M`).
- **Interactive Visualizations**: View comprehensive charts including:
  - Holders Over Time (Top, Mid, and Low Tiers)
  - Distribution Shift (Stacked area representing Wallets by Size)
  - Growth Rate vs Baseline
  - Gini Concentration Index (Wealth Inequality tracker over time)
  - Tier Graduation Heatmaps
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
When a user enters a token ID (e.g., `0.0.731861`), the tool queries the Mirror Node to find the exact `created_timestamp` of that token. Based on its age, it builds an array of historical timestamps (daily, weekly, or monthly) leading up to today.

For each timestamp, the application recursively paginates through the `/api/v1/tokens/{tokenId}/balances` endpoint, organizing the balances into 17 distinct bracket thresholds. Because it runs on the client, it respects the public Mirror Node rate limits (~100 req/sec) and streams progress back to the user interface dynamically.
