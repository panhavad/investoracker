export const PLATFORMS = {
  csx: { name: 'Cambodia CSX', currency: 'KHR', source: 'Cambodia open data portal (data.mef.gov.kh)' },
  binance: { name: 'Binance', currency: 'USD', source: 'Binance public market data' },
  moomoo: { name: 'Moomoo', currency: 'USD', source: 'Yahoo Finance' },
  fidelity: { name: 'Fidelity NetBenefits', currency: 'USD', source: 'Yahoo Finance' },
};

// The CSX feed publishes tickers only, so company names live here. New listings are added automatically by ticker.
export const CSX = {
  ABC: 'ACLEDA Bank Plc.',
  PWSA: 'Phnom Penh Water Supply Authority',
  PPAP: 'Phnom Penh Autonomous Port',
  PAS: 'Sihanoukville Autonomous Port',
  PPSP: 'Phnom Penh SEZ Plc.',
  GTI: 'Grand Twins International (Cambodia) Plc.',
  PEPC: 'Pestech (Cambodia) Plc.',
  CGSM: 'CAMGSM Plc. (Cellcard)',
  MJQE: 'Mengly J. Quach Education Plc.',
  DBDE: 'DBD Engineering Plc.',
  JSL: 'JS Land Plc.',
  PCG: 'PCG',
};

export const COINS = {
  BTC: 'Bitcoin', ETH: 'Ethereum', BNB: 'BNB', SOL: 'Solana', XRP: 'XRP', ADA: 'Cardano', DOGE: 'Dogecoin', TRX: 'TRON',
  TON: 'Toncoin', AVAX: 'Avalanche', LINK: 'Chainlink', DOT: 'Polkadot', LTC: 'Litecoin', BCH: 'Bitcoin Cash', SHIB: 'Shiba Inu',
  UNI: 'Uniswap', NEAR: 'NEAR Protocol', APT: 'Aptos', SUI: 'Sui', ATOM: 'Cosmos', XLM: 'Stellar', FIL: 'Filecoin', ARB: 'Arbitrum',
  OP: 'Optimism', PEPE: 'Pepe', AAVE: 'Aave', ETC: 'Ethereum Classic', HBAR: 'Hedera', ICP: 'Internet Computer', USDC: 'USD Coin',
};

export const POPULAR_US = [
  ['AAPL', 'Apple Inc.', 'NASDAQ'], ['MSFT', 'Microsoft Corporation', 'NASDAQ'], ['NVDA', 'NVIDIA Corporation', 'NASDAQ'],
  ['TSLA', 'Tesla, Inc.', 'NASDAQ'], ['AMZN', 'Amazon.com, Inc.', 'NASDAQ'], ['GOOGL', 'Alphabet Inc.', 'NASDAQ'],
  ['META', 'Meta Platforms, Inc.', 'NASDAQ'], ['AMD', 'Advanced Micro Devices, Inc.', 'NASDAQ'], ['AVGO', 'Broadcom Inc.', 'NASDAQ'],
  ['NFLX', 'Netflix, Inc.', 'NASDAQ'], ['PLTR', 'Palantir Technologies Inc.', 'NASDAQ'], ['BRK.B', 'Berkshire Hathaway Inc.', 'NYSE'],
  ['JPM', 'JPMorgan Chase & Co.', 'NYSE'], ['V', 'Visa Inc.', 'NYSE'], ['KO', 'The Coca-Cola Company', 'NYSE'],
  ['SPY', 'SPDR S&P 500 ETF Trust', 'NYSE Arca', 'ETF'], ['VOO', 'Vanguard S&P 500 ETF', 'NYSE Arca', 'ETF'],
  ['QQQ', 'Invesco QQQ Trust', 'NASDAQ', 'ETF'], ['VTI', 'Vanguard Total Stock Market ETF', 'NYSE Arca', 'ETF'],
  ['SCHD', 'Schwab U.S. Dividend Equity ETF', 'NYSE Arca', 'ETF'],
];

export const POPULAR_HK = [
  ['0700.HK', 'Tencent Holdings Limited'], ['9988.HK', 'Alibaba Group Holding Limited'], ['3690.HK', 'Meituan'],
  ['1810.HK', 'Xiaomi Corporation'], ['1211.HK', 'BYD Company Limited'], ['0005.HK', 'HSBC Holdings plc'],
  ['2800.HK', 'Tracker Fund of Hong Kong', 'ETF'],
];

export const FIDELITY_FUNDS = [
  ['FXAIX', 'Fidelity 500 Index Fund'], ['FSKAX', 'Fidelity Total Market Index Fund'], ['FTIHX', 'Fidelity Total International Index Fund'],
  ['FZROX', 'Fidelity ZERO Total Market Index Fund'], ['FZILX', 'Fidelity ZERO International Index Fund'], ['FNILX', 'Fidelity ZERO Large Cap Index Fund'],
  ['FXNAX', 'Fidelity U.S. Bond Index Fund'], ['FCNTX', 'Fidelity Contrafund'], ['FBGRX', 'Fidelity Blue Chip Growth Fund'],
  ['FSPGX', 'Fidelity Large Cap Growth Index Fund'], ['FSMDX', 'Fidelity Mid Cap Index Fund'], ['FSSNX', 'Fidelity Small Cap Index Fund'],
  ['FBALX', 'Fidelity Balanced Fund'], ['FDKLX', 'Fidelity Freedom Index 2060 Fund'], ['FIPFX', 'Fidelity Freedom Index 2050 Fund'],
];
