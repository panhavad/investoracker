# Test report

- Result: **PASSED**
- Version: 1.0.1
- Date: 2026-12-25 08:06 UTC
- Node.js: v26.15.1
- Tests: 48 passed, 0 failed

## accounts.test.js

| Test | Result | Time |
| --- | --- | ---: |
| First sign-up is the administrator, later ones wait for approval | Pass | 172 ms |
| Administrator adds a user, who must replace the temporary password | Pass | 693 ms |
| Password reset signs the user out and replaces the password; removal ends access | Pass | 550 ms |
| Expired users can sign in but do nothing until a license key reactivates them | Pass | 337 ms |
| Administrator renews without a key; accounts without an end date refuse keys | Pass | 164 ms |
| Two-factor: set up, sign in with a code, use a recovery code once, turn off | Pass | 483 ms |
| Administrators can turn off two-factor for someone who lost their phone | Pass | 221 ms |
| Tour completion is remembered | Pass | 4 ms |
| Landing page is on by default and can be switched off by the administrator | Pass | 11 ms |
| Google sign-in: configured in settings, creates pending users, links only while signed in | Pass | 136 ms |
| Pages are never cached, hashed files are cached forever, and the build is announced | Pass | 30 ms |

## engine.test.js

| Test | Result | Time |
| --- | --- | ---: |
| Profit engine: one point per day, weekends carry the last close | Pass | 3 ms |
| Profit engine: a withdrawal keeps earlier profit and lowers the remaining cost | Pass | 0 ms |
| Profit engine: withdrawing everything freezes the result | Pass | 0 ms |
| Profit engine: shares bought before a split are scaled, shares bought on or after it are not | Pass | 0 ms |
| Profit engine: exchange rates apply on the day money moved, and without prices the trade price is used | Pass | 0 ms |
| Profit engine: overdraw is found at the date it happens, regardless of entry order | Pass | 0 ms |
| Durations: months clamp to the last day and leap years are respected | Pass | 1 ms |
| Authenticator codes match RFC 6238 and cannot be replayed | Pass | 1 ms |
| US listing file: test issues are skipped and share classes map to the price source format | Pass | 1 ms |
| Price import: plain lines, exchange exports with headers, quoted thousands and day-first dates | Pass | 1 ms |

## portfolio.test.js

| Test | Result | Time |
| --- | --- | ---: |
| Every platform offers a searchable list of investments | Pass | 60 ms |
| Money alone is enough: price is looked up, quantity derived, and a point stored for every day | Pass | 175 ms |
| Quantity alone, both values, and price at the exact minute for coins | Pass | 167 ms |
| Withdrawals: by amount, everything, and never more than was held on that day | Pass | 174 ms |
| Editing or deleting a transaction rewrites history, and cannot break the ledger | Pass | 167 ms |
| CSX: riel is converted, the buy price is used until collection starts, and own prices fill the gap | Pass | 150 ms |
| A stock split found later rescales the holding instead of showing a crash | Pass | 143 ms |
| Scheduled refresh stores new points and survives a source outage | Pass | 180 ms |
| Totals add up across platforms and foreign currencies | Pass | 136 ms |

## security.test.js

| Test | Result | Time |
| --- | --- | ---: |
| Anonymous visitors reach no data or administration route | Pass | 23 ms |
| Normal users cannot use any administration route | Pass | 40 ms |
| Users cannot read, change or delete each other's records | Pass | 28 ms |
| Sign-up cannot grant itself a role, approval or expiry | Pass | 147 ms |
| State changes without the application header are refused (CSRF) | Pass | 6 ms |
| Session cookies are HttpOnly, SameSite, Secure behind HTTPS, and only their hash is stored | Pass | 143 ms |
| Signing out and changing the password end sessions on the server | Pass | 532 ms |
| SQL and script injection attempts are stored or searched as plain text | Pass | 11 ms |
| Malformed and oversized input is rejected without a server error | Pass | 29 ms |
| Files outside the public folder cannot be read | Pass | 26 ms |
| Security headers are present and scripts are limited to this server | Pass | 5 ms |
| Secrets never appear in responses | Pass | 10 ms |
| Administrators cannot lock themselves out | Pass | 7 ms |
| Password guessing is blocked, also when the guesses arrive in parallel | Pass | 1145 ms |
| A stranger cannot lock the owner out, while guessing from many addresses still ends | Pass | 4391 ms |
| With a setup code configured, a stranger cannot claim the administrator account | Pass | 220 ms |
| A pending two-factor sign-in is discarded after five wrong codes | Pass | 235 ms |
| Deployment files expose no port, no updater and no secret | Pass | 4 ms |
