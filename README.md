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
| `1.0.1` | Version in `package.json`; replaced when the same version is pushed again |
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
  CSX["data.mef.gov.kh<br/>CSX prices, USD/KHR"]
  Binance["Binance public data"]
  Yahoo["Yahoo Finance<br/>stocks, ETFs, funds, splits"]
  Nasdaq["nasdaqtrader.com<br/>US listings"]
  Google["Google sign-in"]

  Browser --> Tunnel --> Static
  Tunnel --> API
  API --> Auth --> DB
  API --> Portfolio --> Engine
  Portfolio --> DB
  Portfolio --> Market --> DB
  Timer --> Portfolio
  Market --> CSX
  Market --> Binance
  Market --> Yahoo
  Market --> Nasdaq
  Auth --> Google
```

| Folder | Contents |
| --- | --- |
| `server/` | API, accounts, profit engine, price collection, database migrations |
| `client/` | React interface |
| `test/` | Automated tests with simulated price sources |
| `reports/` | Saved test reports and history |
| `scripts/` | Test runner that writes the reports |

## Where prices come from

| Platform | Investments to choose from | Prices |
| --- | --- | --- |
| Cambodia CSX | Every listed company; new listings appear by themselves | Cambodian government open data portal |
| Binance | Every coin traded against USDT, with USDT counted as one US dollar | Binance public market data, exact to the minute of your purchase |
| Moomoo | All US stocks and ETFs, plus Hong Kong, Singapore, Australia, Japan, Malaysia and Canada through search | Yahoo Finance |
| Fidelity NetBenefits | US stocks, ETFs and mutual funds | Yahoo Finance |

Known limits:

- **CSX has no public price history.** Collection starts when the application is first run. Before that the chart holds the price you paid; add past prices by hand or import a CSV on the holding's page to fill the gap. The government feed can also lag several days, so each price shows its date.
- Yahoo Finance is an unofficial source without a guarantee. If it fails, the last known prices stay in use, the failure is shown under Settings, and missing days are filled in later.
- Employer-only funds without a public ticker (some 401(k) trusts) cannot be priced automatically and are not in the list.
- Dividends and staking rewards are not tracked.

## How profit is calculated

`profit = value now + money withdrawn - money put in`

- Fees are added to money put in, and taken off money withdrawn.
- Average cost is used for what remains after a partial withdrawal.
- Quantities bought before a share split are adjusted to today's shares.
- Foreign currency is converted with the rate of the day the money moved, and value with the rate of each charted day. The KHR view shows the dollar figures at the latest rate.

## Workflows

### Record a purchase

```mermaid
sequenceDiagram
  actor U as User
  participant W as Browser
  participant A as API
  participant M as Price collector
  participant D as Database
  U->>W: Choose platform and investment
  W->>A: Search the list
  A-->>W: Matching stocks, funds or coins
  U->>W: Date, time and money (or quantity)
  W->>A: Price at that moment?
  A->>M: Look up, download if missing
  M-->>W: Price, the other field is calculated
  U->>W: Save
  W->>A: Purchase
  A->>M: Get daily closes, splits and exchange rates since that date
  A->>D: Save purchase and one profit point per day
  A-->>W: Chart from purchase date to today
```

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

The page itself is never cached, and script and style file names change with every build.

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
Full suite: **PASSED**, 48 of 48 passed on 2026-12-25 08:06 UTC (version 1.0.1).

| Area | Passed | Failed |
| --- | ---: | ---: |
| accounts.test.js | 11 | 0 |
| engine.test.js | 10 | 0 |
| portfolio.test.js | 9 | 0 |
| security.test.js | 18 | 0 |
<!-- test-summary:end -->

<!-- security-summary:start -->
Security suite: **PASSED**, 18 of 18 passed on 2026-12-25 07:57 UTC (version 1.0.0). Dependency audit (npm audit, all packages): 0 critical, 0 high, 0 moderate, 0 low.
<!-- security-summary:end -->
