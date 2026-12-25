# Security test report

- Result: **PASSED**
- Version: 1.5.0
- Date: 2026-12-25 12:49 UTC
- Node.js: v26.15.1
- Tests: 18 passed, 0 failed
- Dependency audit (npm audit, all packages): 0 critical, 0 high, 0 moderate, 0 low.

## security.test.js

| Test | Result | Time |
| --- | --- | ---: |
| Anonymous visitors reach no data or administration route | Pass | 33 ms |
| Normal users cannot use any administration route | Pass | 52 ms |
| Users cannot read, change or delete each other's records | Pass | 43 ms |
| Sign-up cannot grant itself a role, approval or expiry | Pass | 192 ms |
| State changes without the application header are refused (CSRF) | Pass | 6 ms |
| Session cookies are HttpOnly, SameSite, Secure behind HTTPS, and only their hash is stored | Pass | 275 ms |
| Signing out and changing the password end sessions on the server | Pass | 917 ms |
| SQL and script injection attempts are stored or searched as plain text | Pass | 16 ms |
| Malformed and oversized input is rejected without a server error | Pass | 42 ms |
| Files outside the public folder cannot be read | Pass | 39 ms |
| Security headers are present and scripts are limited to this server | Pass | 8 ms |
| Secrets never appear in responses | Pass | 18 ms |
| Administrators cannot lock themselves out | Pass | 8 ms |
| Password guessing is blocked, also when the guesses arrive in parallel | Pass | 2349 ms |
| A stranger cannot lock the owner out, while guessing from many addresses still ends | Pass | 11467 ms |
| With a setup code configured, a stranger cannot claim the administrator account | Pass | 811 ms |
| A pending two-factor sign-in is discarded after five wrong codes | Pass | 1211 ms |
| Deployment files expose no port, no updater and no secret | Pass | 66 ms |
