# Test report

- Result: **PASSED**
- Version: 1.5.0
- Date: 2026-12-25 12:48 UTC
- Node.js: v26.15.1
- Tests: 86 passed, 0 failed

## accounts.test.js

| Test | Result | Time |
| --- | --- | ---: |
| First sign-up is the administrator, later ones wait for approval | Pass | 543 ms |
| Administrator adds a user, who must replace the temporary password | Pass | 1652 ms |
| Password reset signs the user out and replaces the password; removal ends access | Pass | 1252 ms |
| Expired users can sign in but do nothing until a license key reactivates them | Pass | 1029 ms |
| Administrator renews without a key; accounts without an end date refuse keys | Pass | 479 ms |
| Two-factor: set up, sign in with a code, use a recovery code once, turn off | Pass | 1881 ms |
| Administrators can turn off two-factor for someone who lost their phone | Pass | 819 ms |
| Tour completion is remembered | Pass | 15 ms |
| Landing page is on by default and can be switched off by the administrator | Pass | 50 ms |
| Google sign-in: configured in settings, creates pending users, links only while signed in | Pass | 474 ms |
| Pages are never cached, hashed files are cached forever, and the build is announced | Pass | 75 ms |

## engine.test.js

| Test | Result | Time |
| --- | --- | ---: |
| Profit engine: one point per day, weekends carry the last close | Pass | 18 ms |
| Profit engine: a withdrawal keeps earlier profit and lowers the remaining cost | Pass | 1 ms |
| Profit engine: withdrawing everything freezes the result | Pass | 1 ms |
| Profit engine: shares bought before a split are scaled, shares bought on or after it are not | Pass | 1 ms |
| Profit engine: exchange rates apply on the day money moved, and without prices the trade price is used | Pass | 1 ms |
| Profit engine: overdraw is found at the date it happens, regardless of entry order | Pass | 1 ms |
| Durations: months clamp to the last day and leap years are respected | Pass | 1 ms |
| Authenticator codes match RFC 6238 and cannot be replayed | Pass | 3 ms |
| US listing file: test issues are skipped and share classes map to the price source format | Pass | 2 ms |
| Price import: plain lines, exchange exports with headers, quoted thousands and day-first dates | Pass | 5 ms |

## photo.test.js

| Test | Result | Time |
| --- | --- | ---: |
| Photo: Binance order details, fee in another coin is not taken as money | Pass | 56 ms |
| Photo: Moomoo order with labels above their values, and US time is reported | Pass | 4 ms |
| Photo: Fidelity confirmation uses month first and ignores the settlement date | Pass | 4 ms |
| Photo: Cambodian order in riel, sold, day first | Pass | 2 ms |
| Photo: a sentence is enough, and money is calculated from quantity and price | Pass | 3 ms |
| Photo: unclear or missing parts are said, not invented | Pass | 5 ms |
| Photo: the investment is chosen only when it is clear | Pass | 11 ms |
| Time field: 24-hour with seconds, forgiving about how it is typed | Pass | 2 ms |
| Chart: long histories are drawn with fewer points but keep peaks, dips, both ends and trade days | Pass | 13 ms |
| Photo: fees are taken as printed, in money or in percent | Pass | 5 ms |
| Photo: "Current Security" on a CSX screen is the number of shares | Pass | 2 ms |
| Photo: a CSX holdings table gives one entry per share, with the price that was paid | Pass | 30 ms |
| Photo: headings damaged by a bad photo are still understood | Pass | 4 ms |
| Photo: CSX holdings shown as cards, named by company | Pass | 26 ms |
| Photo: a Binance order history gives every order with its own date, side and fee | Pass | 13 ms |
| Photo: a Moomoo table with stacked columns, and one platform question for all rows | Pass | 25 ms |
| Photo: days printed as headings, a trade date shared by all rows, and single trades stay single | Pass | 21 ms |
| Photo: words are put back in their columns, also when the photo is tilted | Pass | 10 ms |
| Photo: two readings are compared; proof wins, a lost decimal point is restored, the rest is pointed out | Pass | 15 ms |
| Photo: Tokyo shares by code or name, with amounts in yen | Pass | 10 ms |
| Photo: US shares paid in yen keep the yen amount and do not count as misread | Pass | 1 ms |
| A fund price per 10,000 units does not inflate the money or the units calculated from it | Pass | 1 ms |

## portfolio.test.js

| Test | Result | Time |
| --- | --- | ---: |
| Every platform offers a searchable list of investments | Pass | 298 ms |
| Money alone is enough: price is looked up, quantity derived, and a point stored for every day | Pass | 471 ms |
| Quantity alone, both values, and price at the exact minute for coins | Pass | 389 ms |
| Withdrawals: by amount, everything, and never more than was held on that day | Pass | 388 ms |
| Editing or deleting a transaction rewrites history, and cannot break the ledger | Pass | 379 ms |
| CSX: riel is converted, the buy price is used until collection starts, and own prices fill the gap | Pass | 375 ms |
| A stock split found later rescales the holding instead of showing a crash | Pass | 386 ms |
| Scheduled refresh stores new points and survives a source outage | Pass | 422 ms |
| Totals add up across platforms and foreign currencies | Pass | 318 ms |
| Exchange rates: few calls at a time, and days before the feed begins are asked for only once | Pass | 1356 ms |
| Progress: saving a purchase reports named steps up to 100% and then the normal answer | Pass | 438 ms |
| Progress: a failure keeps its status and message, whether it happens before or during the work | Pass | 430 ms |
| Progress: refreshing prices joins a running refresh and never names what others hold | Pass | 545 ms |
| Background: the entry is saved at once, then every day from the purchase to today is calculated | Pass | 569 ms |
| Background: several entries in a row share one calculation, and a source outage is reported without losing the entry | Pass | 503 ms |
| Time: seconds are kept and used for the coin price, and the older HH:MM form still works | Pass | 410 ms |
| Photo: words from a photo are matched to investments, and odd input is harmless | Pass | 15 ms |
| Fees: a percentage is applied to the money and remembered as a percentage | Pass | 385 ms |
| Month-end history and today's price come from companiesmarketcap.com, exact closes from the official feed | Pass | 476 ms |
| The official feed carries on alone when the site cannot be read | Pass | 367 ms |
| Tokyo shares have their own list, taken from the official JPX file | Pass | 166 ms |
| Moomoo funds: Japanese funds are found in English, priced per 10,000 units and never mixed up between companies | Pass | 972 ms |
| Moomoo funds elsewhere: search asks for the real currency and still leaves out unlisted shares | Pass | 19 ms |
| In yen, a fallen yen is profit on US shares and no change on Tokyo shares | Pass | 63 ms |
| US shares paid in yen are converted at the rate of that day and stay in yen when edited | Pass | 53 ms |

## security.test.js

| Test | Result | Time |
| --- | --- | ---: |
| Anonymous visitors reach no data or administration route | Pass | 49 ms |
| Normal users cannot use any administration route | Pass | 77 ms |
| Users cannot read, change or delete each other's records | Pass | 82 ms |
| Sign-up cannot grant itself a role, approval or expiry | Pass | 311 ms |
| State changes without the application header are refused (CSRF) | Pass | 10 ms |
| Session cookies are HttpOnly, SameSite, Secure behind HTTPS, and only their hash is stored | Pass | 350 ms |
| Signing out and changing the password end sessions on the server | Pass | 1308 ms |
| SQL and script injection attempts are stored or searched as plain text | Pass | 26 ms |
| Malformed and oversized input is rejected without a server error | Pass | 74 ms |
| Files outside the public folder cannot be read | Pass | 55 ms |
| Security headers are present and scripts are limited to this server | Pass | 10 ms |
| Secrets never appear in responses | Pass | 29 ms |
| Administrators cannot lock themselves out | Pass | 13 ms |
| Password guessing is blocked, also when the guesses arrive in parallel | Pass | 3831 ms |
| A stranger cannot lock the owner out, while guessing from many addresses still ends | Pass | 12503 ms |
| With a setup code configured, a stranger cannot claim the administrator account | Pass | 633 ms |
| A pending two-factor sign-in is discarded after five wrong codes | Pass | 611 ms |
| Deployment files expose no port, no updater and no secret | Pass | 11 ms |
