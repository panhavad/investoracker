# Rules for changing this project

- Run `npm run dev` for local work. Do not use Docker for local testing.
- After adding, changing or removing a feature: add or update its test, run `npm test`, and keep the reports it writes. Run `npm run release` before deploying.
- Stay backward compatible. Never edit a released entry in `MIGRATIONS` (`server/db.js`); append a new one. Do not remove or rename API fields, routes, settings or environment variables that existing installations use.
- Raise `version` in `package.json` for every release; it is shown on the sign-in page and in the sidebar.
- No emojis in the interface. Use `lucide-react` icons, and give every input an icon through `Field`.
- Support both themes: use the color variables in `client/src/styles.css`, never fixed colors.
- `docker-compose.yml` publishes no ports, uses the external network `tunnel_net`, and contains no auto-updater. The application listens on port 80.
- Every new API route needs `requireActive` or `requireAdmin`, and every portfolio query must filter by the signed-in user.
- Update the diagrams in `README.md` when a workflow changes.
