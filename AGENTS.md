# Project instructions

Read this whole file before doing any work here, in every session. **Owner requirements** are the owner's explicit instructions: follow them, and do not drop or weaken one unless the owner says so. If a new request conflicts with one, follow the new request and update this file. When the owner gives a new lasting instruction, add it here in the same change.

## Owner requirements

### Product

- JavaScript-based system that tracks invested money on four platforms: Cambodia CSX, Binance, Moomoo and Fidelity NetBenefits (written "NetFedility" in the original request).
- Each platform has its own list of investments. The user selects one and enters when they bought it and the amount or money they put in. Prices are collected automatically.
- Time inputs use the 24-hour format and go down to the second.
- The user can add a photo of a trade; the system recognizes the values and fills in the form for them. One photo may show several stocks at the same time, and all of them are recognized.
- Use the fee as the photo shows it: a percentage when it is printed as %, money when it is printed as a currency amount.
- On CSX pictures, "Current Security" is the number of shares.
- CSX prices come from https://companiesmarketcap.com/.
- Moomoo includes Moomoo Japan, and the Japanese yen (JPY) is supported.
- Moomoo includes its mutual funds as well.
- After an entry, go through all price history up to now and fill in profit and loss from the purchase time to now. When this takes time, show the user that the calculation is running in the background.
- Draw the graph from the purchase date to now, and store every calculated profit and loss point.
- The user can enter money they withdraw, so the figures stay real.

### How to work

- For fixes, tests and verification, run the local development environment (`npm run dev`). Do not use Docker locally: it slows the machine down.
- After a change, give the owner a picture of the end result. Where possible, make changes live in front of them (integrated browser on the dev server) so they can steer.
- Commit and push under the owner's own git identity (`panhavad`), to https://github.com/panhavad/investoracker. Never add Copilot as co-author or contributor.

### Docker and deployment

- Build the application image locally. Never pull an application image from Docker Hub.
- `docker-compose.yml` uses the network `tunnel_net` with `external: true`.
- No auto-updater service or script in `Dockerfile` or `docker-compose.yml`.
- Every push to `main` runs a workflow that releases the Docker package (`.github/workflows/docker-release.yml`, published to `ghcr.io`).
- The application listens on port `80` by default. Do not expose ports on the host.

### Accounts

- Google sign-in, with the client ID and secret set by the administrator in the settings screen.
- Two-factor authentication through an authenticator app, available to all users.
- The administrator can add users, remove users and reset other users' passwords.
- The first person to sign up on a new deployment is the administrator.
- New registrations need administrator approval. Unapproved users can sign in but cannot do anything.

### Expiration and licenses

- The administrator can set an expiration date for other users.
- An expired user can still sign in, but every feature is greyed out and disabled until reactivation.
- The administrator can generate license keys with custom durations.
- An expired user reactivates with a license key, or the administrator renews the account without one.

### Interface

- No emojis anywhere. Use professional icons that fit the subject, including inside or next to every input field.
- Offer dark mode and light mode.
- Show an onboarding tour on first sign-in, and keep a way to reopen it at any time.
- Show the application version on the sign-in page and inside the application. Inside, it sits at the bottom left with the release date.
- The user profile and sign out are at the top right only. The help and tour button is an icon at the bottom left.
- Follow the reference design: a clean admin dashboard with a grouped sidebar, green accent, soft white cards, tinted icon tiles, quick actions, and donut and bar charts. `docs/screenshots/overview-light.png` shows the current look.
- Every loading or waiting moment uses lazy loading and shows a percentage together with what is being loaded at that moment.
- Do not waste space. Summary cards keep icon, label and value on one line.

### Landing page and cache

- Provide a landing page that the administrator can turn on or off. It is on by default.
- After a server update users must see the changes immediately. Stale browser caches or cookies must never hide them.

### Testing and documentation

- Run security tests before deployment.
- Every change stays backward compatible and does not break existing features.
- Run the tests every time a feature is added or removed, and save the report in the project.
- `README.md` contains a system structure diagram, workflow diagrams for all features and component communication, and a test summary.

## How the code meets them

- After adding, changing or removing a feature: add or update its test, run `npm test`, and keep the files it writes in `reports/`. Before deploying, run `npm run release` (all tests, security tests, dependency audit, build).
- Never edit a released entry in `MIGRATIONS` (`server/db.js`); append a new one. Do not remove or rename API fields, routes, settings or environment variables that existing installations use.
- Raise the version for every release with `npm version <number> --no-git-tag-version`; it also sets `releaseDate` in `package.json`.
- Give every input an icon through `Field` (`client/src/components/ui.jsx`), with icons from `lucide-react`.
- Show waiting only through `Loader`, `Loading` or a `Button` with `progress` (`client/src/components`). Percentages count finished work (`shared/progress.js`), never a timer. Slow API routes use `withProgress` (`server/http.js`) and must not name investments of other users. New pages are added as parts in `client/src/parts.js`.
- Use `TimeField` (`client/src/components/ui.jsx`) for times, never `type="time"`: the browser would show it in the format of the device language.
- Photos are read in the browser (`client/src/photo.js`, rules in `client/src/photo-text.js`) and are never uploaded or sent to another service. Only fill in what is printed, and let the user check it before saving.
- The interface saves entries with `background: true`; `calculateLater` in `server/portfolio.js` then does the slow work. Keep the older form without it working.
- Moomoo Japan is part of the platform `moomoo`: Tokyo shares have the currency JPY and a symbol such as `7203.T`. Show its name with `platformName` (`client/src/components/ui.jsx`).
- Mutual funds of Moomoo Japan (`server/market/funds.js`) are quoted per 10,000 units: prices are stored per unit with `price_units` 10,000, and the interface shows them with `unitPrice` (`client/src/format.js`). Match funds by name and company, because two companies can use the same fund name.
- Japanese fund prices come only from the public API of Mitsubishi UFJ Asset Management. The fund library (toushin-lib.fwg.ne.jp) forbids automatic collection and the other companies reserve their data: do not collect from them, let the user import the file (provider `manual`).
- Never convert portfolio totals with today's rate. Views in KHR or JPY use the rate of each day (`pointsIn` in `server/portfolio.js`), otherwise a currency move shows a false profit.
- Use the color variables in `client/src/styles.css`, never fixed colors, so both themes work.
- Every new API route needs `requireActive` or `requireAdmin`, and every portfolio query must filter by the signed-in user.
- Keep the build check (`X-App-Build`) and the cache headers in `server/app.js`: they make updates appear immediately.
- Update the diagrams in `README.md` when a workflow changes.
- `server/market/marketcap.js` reads only the free pages of companiesmarketcap.com, one at a time and at most every 10 minutes; do not use its paid downloads. The government open data feed stays as the second source for exact closes and for companies the site does not list. The exchange's own site has a bot check: do not bypass it.
