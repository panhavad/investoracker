# Security test report

- Result: **PASSED**
- Version: 1.4.0
- Date: 2026-12-25 11:31 UTC
- Node.js: v26.15.1
- Tests: 18 passed, 0 failed
- Dependency audit (npm audit, all packages): 0 critical, 0 high, 0 moderate, 0 low.

## security.test.js

| Test | Result | Time |
| --- | --- | ---: |
| Anonymous visitors reach no data or administration route | Pass | 200 ms |
| Normal users cannot use any administration route | Pass | 257 ms |
| Users cannot read, change or delete each other's records | Pass | 155 ms |
| Sign-up cannot grant itself a role, approval or expiry | Pass | 458 ms |
| State changes without the application header are refused (CSRF) | Pass | 12 ms |
| Session cookies are HttpOnly, SameSite, Secure behind HTTPS, and only their hash is stored | Pass | 765 ms |
| Signing out and changing the password end sessions on the server | Pass | 2758 ms |
| SQL and script injection attempts are stored or searched as plain text | Pass | 178 ms |
| Malformed and oversized input is rejected without a server error | Pass | 469 ms |
| Files outside the public folder cannot be read | Pass | 305 ms |
| Security headers are present and scripts are limited to this server | Pass | 27 ms |
| Secrets never appear in responses | Pass | 37 ms |
| Administrators cannot lock themselves out | Pass | 41 ms |
| Password guessing is blocked, also when the guesses arrive in parallel | Pass | 5629 ms |
| A stranger cannot lock the owner out, while guessing from many addresses still ends | Pass | 23829 ms |
| With a setup code configured, a stranger cannot claim the administrator account | Pass | 820 ms |
| A pending two-factor sign-in is discarded after five wrong codes | Pass | 790 ms |
| Deployment files expose no port, no updater and no secret | Pass | 13 ms |
