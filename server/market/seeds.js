export const PLATFORMS = {
  csx: { name: 'Cambodia CSX', currency: 'KHR', source: 'CompaniesMarketCap and the Cambodia open data portal' },
  binance: { name: 'Binance', currency: 'USD', source: 'Binance public market data' },
  moomoo: { name: 'Moomoo', currency: 'USD', source: 'Yahoo Finance', markets: { US: 'USD', JP: 'JPY', HK: 'HKD' } },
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

// Funds offered to investors outside Japan. Others are found through search.
export const MOOMOO_FUNDS = [
  ['VTSAX', 'Vanguard Total Stock Market Index Fund Admiral Shares'], ['VFIAX', 'Vanguard 500 Index Fund Admiral Shares'], ['VTIAX', 'Vanguard Total International Stock Index Fund Admiral Shares'],
  ['VBTLX', 'Vanguard Total Bond Market Index Fund Admiral Shares'], ['SWPPX', 'Schwab S&P 500 Index Fund'], ['FXAIX', 'Fidelity 500 Index Fund'], ['FCNTX', 'Fidelity Contrafund'],
  ['0P0000X7WR', 'Allianz Income and Growth AM USD', 'USD', 'Offshore'], ['0P0000Y61U.HK', 'Allianz Income and Growth AM HKD', 'HKD', 'Hong Kong'], ['0P0001PDPJ', 'CSOP USD Money Market', 'USD', 'Offshore'],
];

export const POPULAR_JP = [
  ['7203.T', 'Toyota Motor Corporation'], ['6758.T', 'Sony Group Corporation'], ['7974.T', 'Nintendo Co., Ltd.'], ['8306.T', 'Mitsubishi UFJ Financial Group, Inc.'],
  ['9984.T', 'SoftBank Group Corp.'], ['9432.T', 'NTT, Inc.'], ['6861.T', 'Keyence Corporation'], ['8035.T', 'Tokyo Electron Limited'], ['6501.T', 'Hitachi, Ltd.'],
  ['9983.T', 'Fast Retailing Co., Ltd.'], ['7267.T', 'Honda Motor Co., Ltd.'], ['8058.T', 'Mitsubishi Corporation'], ['4063.T', 'Shin-Etsu Chemical Co., Ltd.'], ['7011.T', 'Mitsubishi Heavy Industries, Ltd.'],
  ['1306.T', 'NEXT FUNDS TOPIX Exchange Traded Fund', 'ETF'], ['1321.T', 'NEXT FUNDS Nikkei 225 Exchange Traded Fund', 'ETF'],
];
