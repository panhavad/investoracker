# Test report

- Result: **PASSED**
- Version: 1.2.1
- Date: 2026-12-25 10:36 UTC
- Node.js: v26.15.1
- Tests: 65 passed, 0 failed

## accounts.test.js

| Test | Result | Time |
| --- | --- | ---: |
| First sign-up is the administrator, later ones wait for approval | Pass | 283 ms |
| Administrator adds a user, who must replace the temporary password | Pass | 1076 ms |
| Password reset signs the user out and replaces the password; removal ends access | Pass | 676 ms |
| Expired users can sign in but do nothing until a license key reactivates them | Pass | 455 ms |
| Administrator renews without a key; accounts without an end date refuse keys | Pass | 276 ms |
| Two-factor: set up, sign in with a code, use a recovery code once, turn off | Pass | 886 ms |
| Administrators can turn off two-factor for someone who lost their phone | Pass | 384 ms |
| Tour completion is remembered | Pass | 9 ms |
| Landing page is on by default and can be switched off by the administrator | Pass | 17 ms |
| Google sign-in: configured in settings, creates pending users, links only while signed in | Pass | 234 ms |
| Pages are never cached, hashed files are cached forever, and the build is announced | Pass | 46 ms |

## engine.test.js

| Test | Result | Time |
| --- | --- | ---: |
| Profit engine: one point per day, weekends carry the last close | Pass | 15 ms |
| Profit engine: a withdrawal keeps earlier profit and lowers the remaining cost | Pass | 2 ms |
| Profit engine: withdrawing everything freezes the result | Pass | 1 ms |
| Profit engine: shares bought before a split are scaled, shares bought on or after it are not | Pass | 2 ms |
| Profit engine: exchange rates apply on the day money moved, and without prices the trade price is used | Pass | 3 ms |
| Profit engine: overdraw is found at the date it happens, regardless of entry order | Pass | 1 ms |
| Durations: months clamp to the last day and leap years are respected | Pass | 1 ms |
| Authenticator codes match RFC 6238 and cannot be replayed | Pass | 3 ms |
| US listing file: test issues are skipped and share classes map to the price source format | Pass | 2 ms |
| Price import: plain lines, exchange exports with headers, quoted thousands and day-first dates | Pass | 4 ms |

## photo.test.js

| Test | Result | Time |
| --- | --- | ---: |
| Photo: Binance order details, fee in another coin is not taken as money | Pass | 35 ms |
| Photo: Moomoo order with labels above their values, and US time is reported | Pass | 3 ms |
| Photo: Fidelity confirmation uses month first and ignores the settlement date | Pass | 2 ms |
| Photo: Cambodian order in riel, sold, day first | Pass | 2 ms |
| Photo: a sentence is enough, and money is calculated from quantity and price | Pass | 1 ms |
| Photo: unclear or missing parts are said, not invented | Pass | 4 ms |
| Photo: the investment is chosen only when it is clear | Pass | 6 ms |
| Time field: 24-hour with seconds, forgiving about how it is typed | Pass | 1 ms |
| Chart: long histories are drawn with fewer points but keep peaks, dips, both ends and trade days | Pass | 12 ms |

## portfolio.test.js

| Test | Result | Time |
| --- | --- | ---: |
| Every platform offers a searchable list of investments | Pass | 57 ms |
| Money alone is enough: price is looked up, quantity derived, and a point stored for every day | Pass | 274 ms |
| Quantity alone, both values, and price at the exact minute for coins | Pass | 207 ms |
| Withdrawals: by amount, everything, and never more than was held on that day | Pass | 237 ms |
| Editing or deleting a transaction rewrites history, and cannot break the ledger | Pass | 299 ms |
| CSX: riel is converted, the buy price is used until collection starts, and own prices fill the gap | Pass | 314 ms |
| A stock split found later rescales the holding instead of showing a crash | Pass | 209 ms |
| Scheduled refresh stores new points and survives a source outage | Pass | 207 ms |
| Totals add up across platforms and foreign currencies | Pass | 183 ms |
| Exchange rates: few calls at a time, and days before the feed begins are asked for only once | Pass | 472 ms |
| Progress: saving a purchase reports named steps up to 100% and then the normal answer | Pass | 281 ms |
| Progress: a failure keeps its status and message, whether it happens before or during the work | Pass | 236 ms |
| Progress: refreshing prices joins a running refresh and never names what others hold | Pass | 279 ms |
| Background: the entry is saved at once, then every day from the purchase to today is calculated | Pass | 250 ms |
| Background: several entries in a row share one calculation, and a source outage is reported without losing the entry | Pass | 219 ms |
| Time: seconds are kept and used for the coin price, and the older HH:MM form still works | Pass | 219 ms |
| Photo: words from a photo are matched to investments, and odd input is harmless | Pass | 6 ms |

## security.test.js

| Test | Result | Time |
| --- | --- | ---: |
| Anonymous visitors reach no data or administration route | Pass | 31 ms |
| Normal users cannot use any administration route | Pass | 40 ms |
| Users cannot read, change or delete each other's records | Pass | 36 ms |
| Sign-up cannot grant itself a role, approval or expiry | Pass | 213 ms |
| State changes without the application header are refused (CSRF) | Pass | 7 ms |
| Session cookies are HttpOnly, SameSite, Secure behind HTTPS, and only their hash is stored | Pass | 295 ms |
| Signing out and changing the password end sessions on the server | Pass | 767 ms |
| SQL and script injection attempts are stored or searched as plain text | Pass | 14 ms |
| Malformed and oversized input is rejected without a server error | Pass | 41 ms |
| Files outside the public folder cannot be read | Pass | 35 ms |
| Security headers are present and scripts are limited to this server | Pass | 6 ms |
| Secrets never appear in responses | Pass | 16 ms |
| Administrators cannot lock themselves out | Pass | 9 ms |
| Password guessing is blocked, also when the guesses arrive in parallel | Pass | 1988 ms |
| A stranger cannot lock the owner out, while guessing from many addresses still ends | Pass | 6163 ms |
| With a setup code configured, a stranger cannot claim the administrator account | Pass | 365 ms |
| A pending two-factor sign-in is discarded after five wrong codes | Pass | 401 ms |
| Deployment files expose no port, no updater and no secret | Pass | 6 ms |
