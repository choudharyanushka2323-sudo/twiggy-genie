# Twiggy Genie
Needs Node 22.6+. Put `DATABASE_URL` in `.env`, then `npm install`, `npm test`, `npm run seed` (once), `npm start`.

Test token: `POST /api/eval/token` with `{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}`.
MCP: Streamable HTTP at `/mcp`, header `Authorization: Bearer <token>`.

Limits: orders follow restaurant opening hours (IST). `confirm_large_order` is set by the calling client, so it does not prove a human agreed.

Genie web app: open http://localhost:3000. Needs `GEMINI_API_KEY` in `.env` (optional `GEMINI_MODEL`). The app, not the model, places orders after you type yes. Allergen rules use the saved profile, so set allergies there.

`npm run eval` runs 25 intents on an in-memory database and writes `evals/RESULTS.md`. Delete `evals/results-*.json` to start fresh.

## Accounts and REST API
`POST /api/auth/signup` and `/api/auth/login` return a bearer token. Then: `GET/PATCH /api/me`, `GET /api/restaurants`, `GET /api/restaurants/:id/menu`, `GET /api/cart`, `PUT /api/cart/items/:dishId`, `POST /api/orders/preview`, `POST /api/orders`, `GET /api/orders/:id`, `POST /api/orders/:id/cancel`. Existing databases need `npm run migrate` once (adds sessions). Not built yet: rate limiting on login.
