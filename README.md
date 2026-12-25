# Investoracker

Keeps track of the money you put into **Cambodia CSX**, **Binance**, **Moomoo** and **Fidelity NetBenefits**. You choose an investment, say when you bought it and how much you put in; prices are collected automatically and one profit-and-loss point is stored for every day since then. Withdrawals are recorded too, so the result stays true.

![Overview](docs/screenshots/overview-light.png)

## Run it

### Local development (no Docker)

Needs Node.js 24 or newer.

```bash
npm install
npm run dev
```

Open http://localhost:5188. The database is created in `data/`. The first account you create is the administrator.

### Docker

```bash
docker network create tunnel_net   # only if it does not exist yet
docker compose up -d --build
```

- The application image is always built from this folder (`pull_policy: build`), never pulled.
- The Node.js base image comes from `public.ecr.aws`, the official mirror, so Docker Hub is not contacted. To use an image you already have: `docker compose build --build-arg NODE_IMAGE=node:26-alpine`.
- The container listens on port **80** inside `tunnel_net` and publishes no host port. Point your tunnel at `http://investoracker:80`.
- **Create your own account before you publish the address**, because the first sign-up becomes the administrator. If the address is already live, set `SETUP_CODE` in `.env` first; that sign-up must then enter the code.
- Data lives in the `investoracker_data` volume. Back up this volume; it also holds the key that encrypts the Google and two-factor secrets.

Settings are optional and documented in [.env.example](.env.example).

### Release package

Every push to `main` runs the [Docker release](.github/workflows/docker-release.yml) workflow. It publishes `ghcr.io/panhavad/investoracker` only when all tests pass and the finished image starts correctly.

| Tag | Meaning |
| --- | --- |
| `latest` | Newest push to `main` |
| `1.4.0` | Version in `package.json`; replaced when the same version is pushed again |
| `sha-abc1234` | One exact commit; use it to go back to an earlier build |

`docker-compose.yml` still builds locally and does not use this package. Servers are never updated by the workflow. Images are built for `linux/amd64`.

## System structure

```mermaid
flowchart LR
  Browser["Browser<br/>React app"]
  Tunnel["Tunnel or reverse proxy<br/>HTTPS"]
  subgraph Container["investoracker container, port 80, network tunnel_net"]
    Static["Page and hashed assets"]
    API["Express API<br/>app.js"]
    Auth["Accounts, 2FA, Google, licenses<br/>auth.js, admin.js"]
    Portfolio["Transactions and history<br/>portfolio.js"]
    Engine["Profit engine<br/>engine.js"]
    Market["Price collector<br/>market/"]
    Timer["Timer, every 5 min"]
    DB[("SQLite<br/>/data volume")]
  end
  CSX["data.mef.gov.kh<br/>exact CSX closes, USD/KHR"]
  Cap["companiesmarketcap.com<br/>CSX prices, month-end history"]
  Binance["Binance public data"]
  Yahoo["Yahoo Finance<br/>stocks, ETFs, funds, splits"]
  Nasdaq["nasdaqtrader.com<br/>US listings"]
  Jpx["jpx.co.jp<br/>Tokyo listings"]
  Funds["Moomoo Japan, IMAJ<br/>Japanese fund list and codes"]
  Mufg["Mitsubishi UFJ fund API<br/>Japanese fund prices"]
  Google["Google sign-in"]

  Browser --> Tunnel --> Static
  Tunnel --> API
  API --> Auth --> DB
  API --> Portfolio --> Engine
  Portfolio --> DB
  Portfolio --> Market --> DB
  Timer --> Portfolio
  Market --> CSX
  Market --> Cap
  Market --> Binance
  Market --> Yahoo
  Market --> Nasdaq
  Market --> Jpx
  Market --> Funds
  Market --> Mufg
  Auth --> Google
```

| Folder | Contents |
| --- | --- |
| `server/` | API, accounts, profit engine, price collection, database migrations |
| `client/` | React interface, split into parts that load when needed |
| `shared/` | Progress calculation used by the server and the interface |
| `test/` | Automated tests with simulated price sources |
| `reports/` | Saved test reports and history |
| `scripts/` | Test runner that writes the reports |

## Where prices come from

| Platform | Investments to choose from | Prices |
| --- | --- | --- |
| Cambodia CSX | Every listed company; new listings appear by themselves | companiesmarketcap.com: current prices and month-end closes since August 2022. Cambodian government open data portal: exact closes, some days late, and companies the site does not list |
| Binance | Every coin traded against USDT, with USDT counted as one US dollar | Binance public market data, exact to the minute of your purchase |
| Moomoo, including Moomoo Japan | All US stocks and ETFs, every Tokyo stock, ETF and REIT from the official JPX list, plus Hong Kong, Singapore, Australia, Malaysia and Canada through search. Mutual funds: every fund on the official list of Moomoo Japan, and US, Hong Kong and Singapore funds through search | Yahoo Finance; Mitsubishi UFJ Asset Management for its own Japanese funds (such as eMAXIS); prices added by you for other Japanese funds |
| Fidelity NetBenefits | US stocks, ETFs and mutual funds | Yahoo Finance |

Known limits:

- **CSX history is monthly.** CompaniesMarketCap shows one closing price per month for free, so charts move in monthly steps until daily collection started. Add past prices by hand or import a CSV on the holding's page to fill in more days. DBDE, JSL and PCG are not on the site and have no history.
- CompaniesMarketCap shows dollars. Month-end closes are converted back to riel, exactly on about 6 days in 10 and otherwise closely. A current price is rounded to cents there, so it can be slightly off until the official close arrives.
- The terms of CompaniesMarketCap allow reuse for editorial purposes only and ask for permission for other uses. Ask them before offering this service to others.
- Yahoo Finance is an unofficial source without a guarantee. If it fails, the last known prices stay in use, the failure is shown under Settings, and missing days are filled in later.
- Employer-only funds without a public ticker (some 401(k) trusts) cannot be priced automatically and are not in the list.
- **Most Japanese mutual funds need a price file from you.** Only Mitsubishi UFJ (98 of the 647 funds at Moomoo Japan) offers its prices to other programs. The official fund library covers all funds but forbids automatic collection, so for the others you download the price file there yourself and import it on the holding's page. Until then such a fund is shown at what you paid.
- The Mitsubishi UFJ service answers for one day at a time. A new fund first gets daily prices around the purchase and for the last three months and weekly ones in between; the refreshes that follow fill in every day.
- The USD/KHR feed has no old rates (it appears to begin around 2025) and limits how often it can be called. Older days use the first known rate, and a long period is completed over several refreshes.
- Dividends, fund payouts and staking rewards are not tracked.

## How profit is calculated

`profit = value now + money withdrawn - money put in`

- The portfolio can be shown in dollars, riel or yen. Riel and yen figures are calculated with the rate of each day, so profit in yen includes what the yen gained or lost, as it does for someone who saves in yen. Percentages therefore differ between currencies.
- US and other foreign shares at Moomoo can be entered in yen. The yen amount is kept and converted with the market rate of that day; the rate Moomoo charged may differ a little.
- Every day since the purchase is stored. Charts longer than 600 days draw fewer points, keeping every high, low and trade day.
- Fees are added to money put in, and taken off money withdrawn.
- Average cost is used for what remains after a partial withdrawal.
- Japanese funds are quoted per 10,000 units, as in the Moomoo app, and counted in whole units.
- Quantities bought before a share split are adjusted to today's shares.
- Foreign currency is converted with the rate of the day the money moved, and value with the rate of each charted day.

## Workflows

### Record a purchase

```mermaid
sequenceDiagram
  actor U as User
  participant W as Browser
  participant A as API
  participant J as Background calculation
  participant D as Database
  alt From a photo
    U->>W: Choose, drop or paste a photo
    W->>W: Read the text twice on this device, find every trade and compare both readings
    W->>A: Only the possible symbols and names
    A-->>W: Matching investments
  else By hand
    U->>W: Choose the investment, date, time (24-hour, with seconds) and money
  end
  W->>A: Price at that moment?
  A-->>W: Price, a missing amount or quantity is calculated
  U->>W: Check and save
  W->>A: Entry
  A->>D: Check and save at once
  A-->>W: Saved
  A->>J: Start
  J->>J: Collect daily prices, splits and exchange rates since that day
  J->>D: One profit and loss point per day up to today
  loop until finished
    W->>A: How far?
    A-->>W: Percentage and step, shown in a small panel
  end
  W->>W: Refresh figures and charts
```

![Read from a photo](docs/screenshots/photo-filled.png)

![Several trades from one photo](docs/screenshots/photo-several.png)

The photo reader understands printed English text: order details, confirmations, order histories and lists of holdings, with one or many trades per photo and up to 10 photos at once. Several trades are shown in a list to check before anything is saved, and trades recorded earlier are not selected. A fee is taken as printed, in money or in percent; a fee paid in the traded coin is converted at the trade price. "Current Security" on CSX screens is the number of shares. Photos never leave the device. It only fills in what it finds, points out what is missing or does not add up, and the user confirms before saving. Khmer and Japanese text is not recognized.

![Background calculation](docs/screenshots/background.png)
### Moomoo Japan and yen

```mermaid
flowchart LR
  A[Add purchase, Moomoo] --> B{Country}
  B -- Japan --> C[Tokyo share, price and money in yen]
  B -- US or other --> D{Paid in}
  D -- Own currency --> E[Save]
  D -- Yen --> F[Convert with the rate of that day,<br/>keep the yen amount] --> E
  C --> E
  E --> G[Show everything in USD, KHR or JPY<br/>with the rate of each day]
```

![Portfolio in yen](docs/screenshots/overview-yen.png)

### Moomoo mutual funds

```mermaid
flowchart LR
  A[Add purchase, Moomoo, Funds] --> B[Search by name, code<br/>or English words]
  B --> C{Kind of fund}
  C -- US, Hong Kong, Singapore --> D[Daily prices from Yahoo Finance]
  C -- Japan, Mitsubishi UFJ --> E[Prices from its public API,<br/>older days completed step by step]
  C -- Japan, other companies --> F[Enter money and units,<br/>import the price file on the holding page]
  D --> G[Profit for every day since the purchase]
  E --> G
  F --> G
```

![A Japanese mutual fund](docs/screenshots/fund-holding.png)

### Withdraw money

```mermaid
flowchart LR
  A[Choose a holding] --> B[Date, amount or Withdraw all]
  B --> C{Held enough on that day<br/>and every day after?}
  C -- No --> D[Refused, nothing saved]
  C -- Yes --> E[Save withdrawal] --> F[Recalculate profit history]
```

### Collect prices

```mermaid
flowchart LR
  T[Every 5 minutes] --> P[Read prices of all held investments]
  P --> S{Source reachable?}
  S -- Yes --> W[Store closes, splits and rates]
  S -- No --> K[Keep last prices, show failure in Settings]
  W --> R[Recalculate every holding]
  K --> R
  R --> D[Write only the points that changed]
  D --> I[Add a point to today's chart]
```

### Sign up, approval and expiration

```mermaid
stateDiagram-v2
  [*] --> Administrator: first sign-up
  [*] --> Waiting: later sign-up or Google
  [*] --> Active: added by administrator
  Waiting --> Active: administrator approves
  Active --> Expired: expiration date passes
  Expired --> Active: license key
  Expired --> Active: administrator renews
  note right of Waiting: Can sign in, everything disabled
  note right of Expired: Can sign in, only a license key can be entered
```

### Sign in

```mermaid
flowchart TD
  A[Email and password] --> L{Too many failures?}
  L -- Yes --> X[Blocked for 15 minutes]
  L -- No --> B{Correct?}
  B -- No --> A
  G[Continue with Google] --> H{Known Google account?}
  H -- Yes --> C
  H -- No --> E{Email already has an account?}
  E -- Yes --> M[Sign in with password, then connect Google]
  E -- No --> N[New account waiting for approval]
  B -- Yes --> C{Two-factor on?}
  C -- Yes --> T[Authenticator or recovery code] --> S[Signed in]
  C -- No --> S
```

### Administration

```mermaid
flowchart LR
  Admin --> Users[Users: add, approve, remove,<br/>reset password, set expiration, renew]
  Admin --> Keys[License keys: generate any duration, revoke]
  Admin --> Settings[Settings: landing page, Google sign-in, price sources]
  Keys -- sent to --> User -- enters key --> Active[Account active again]
```

### Publish the Docker package

```mermaid
flowchart LR
  P[Push to main] --> T[Tests, security tests,<br/>dependency audit]
  T -- fail --> X[Stop, nothing published]
  T -- pass --> B[Build the image]
  B --> S[Start it and check health,<br/>version and page]
  S -- fail --> X
  S -- pass --> R[(ghcr.io package:<br/>latest, version, commit)]
```

### Loading with a percentage

```mermaid
sequenceDiagram
  participant P as Small start page
  participant A as Server
  participant S as Price sources
  P->>A: Application, page, settings, account, portfolio (side by side)
  A-->>P: Files and data, counted as they arrive
  Note over P: 45% Loading the application
  P->>P: Page opens, the chart part loads on its own
  P->>A: Slow action, for example save a purchase
  loop every finished step
    A->>S: Next price or exchange rate
    A-->>P: Event: percentage and name of the step
    Note over P: 60% Collecting USD/KHR exchange rates, 4 of 20
  end
  A-->>P: Final event: status and result
```

Percentages count finished work, never time. Clients that do not ask for progress receive plain JSON as before.

![Saving a purchase](docs/screenshots/loading-purchase.png)

### Updates without stale pages

```mermaid
sequenceDiagram
  participant W as Open tab (old build)
  participant A as Server (new build)
  W->>A: Any request, or a check every minute
  A-->>W: Header X-App-Build: new build
  alt Nothing being typed
    W->>W: Reload immediately
  else A form is open
    W->>W: Show "A new version is ready"
  end
```

The page itself is never cached, and script and style file names change with every build. If an open tab needs a part that the update removed, it reloads itself once.

## Google sign-in

1. In Google Cloud Console create an OAuth client of type **Web application**.
2. In Investoracker open **Settings**, copy the redirect address into the Google client, then paste the client ID and secret and save.

The secret is stored encrypted and is never shown again. If the redirect address shown is not your public one, set `PUBLIC_URL`.

## Tests

```bash
npm test                # everything, saves reports/test-report.md
npm run test:security   # security tests and dependency audit, saves reports/security-report.md
npm run release         # both, then a production build; stops at the first failure
```

Run `npm test` whenever a feature is added, changed or removed. Every run is added to [reports/history.md](reports/history.md).

### Summary

<!-- test-summary:start -->
Full suite: **PASSED**, 86 of 86 passed on 2026-12-25 12:48 UTC (version 1.5.0).

| Area | Passed | Failed |
| --- | ---: | ---: |
| accounts.test.js | 11 | 0 |
| engine.test.js | 10 | 0 |
| photo.test.js | 22 | 0 |
| portfolio.test.js | 25 | 0 |
| security.test.js | 18 | 0 |
<!-- test-summary:end -->

<!-- security-summary:start -->
Security suite: **PASSED**, 18 of 18 passed on 2026-12-25 12:49 UTC (version 1.5.0). Dependency audit (npm audit, all packages): 0 critical, 0 high, 0 moderate, 0 low.
<!-- security-summary:end -->
