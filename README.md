# Twiggy Genie

Twiggy food ordering for AI assistants: a commerce backend, an MCP server and Genie, a web chat agent that uses the same tools.

**Live:** https://twiggy-genie-zdob.onrender.com (MCP endpoint: `/mcp`). It runs on a free Render instance that sleeps after 15 minutes idle, so the first request can take about 50 seconds.

## Get a test token
```
curl -X POST https://twiggy-genie-zdob.onrender.com/api/eval/token \
  -H "content-type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```
Returns `{"token":"..."}`. Diets: `veg`, `jain`, `eggetarian`, `nonveg`. Allergens: dairy, gluten, soy, peanut, tree_nut, egg, shellfish (peanuts, nuts, eggs, milk, wheat and soya are accepted as aliases). Unknown allergens are rejected, never ignored.

## Connect an MCP client
Streamable HTTP at `/mcp` with header `Authorization: Bearer <token>`. With MCP Inspector (`npx @modelcontextprotocol/inspector`): transport "Streamable HTTP", the URL above, and the header.

Tools: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`. All have typed input and output schemas. `add_to_cart` sets the quantity (0 removes). `place_order` needs the `confirmation_id` from `preview_order`.

## Accounts and REST API
`POST /api/auth/signup` and `/api/auth/login` return a bearer token. Then `GET/PATCH /api/me`, `GET /api/restaurants`, `GET /api/restaurants/:id/menu`, `GET /api/cart`, `PUT /api/cart/items/:dishId`, `POST /api/orders/preview`, `POST /api/orders`, `GET /api/orders/:id`, `POST /api/orders/:id/cancel`. Orders move PLACED, ACCEPTED, PREPARING, OUT_FOR_DELIVERY, DELIVERED, 30 seconds per stage (simulator).

## Run locally
Node 22.6+. Create `.env` with `DATABASE_URL` (Postgres), `GEMINI_API_KEY`, optional `GEMINI_MODEL`. Then `npm install`, `npm test`, `npm run seed` (once), `npm run migrate` (existing databases), `npm start`, and open http://localhost:3000.

## Guardrails (enforced in code)
- Allergens and diet are checked when adding to the cart, at preview and again at placement. Search and menus never show unsafe dishes.
- `place_order` fails without a valid, unexpired, unused confirmation id for the current cart.
- Totals above ₹2,000, or above the user's profile budget, need an extra confirmation: `place_order` needs `confirm_large_order` and Genie asks for a second "yes".
- Restaurant descriptions are never returned by any tool, so injected text cannot reach the model.
- Closed restaurants (`is_open` false) cannot take orders. Opening hours (IST) are enforced only when `ENFORCE_HOURS=true`, off by default so tests pass at any time of day. Carts hold one restaurant.

## Known limits
- Allergies mentioned only in chat are not enforced by code; they must be in the profile.
- `confirm_large_order` is set by the calling client, so for external MCP clients it shows intent, not human approval. Same for the confirmation id: it proves a preview happened, not that a person read it.
- The profile budget is a default, not a hard cap: going over it needs the extra confirmation.
- Not built: live tracking push, preference memory, voice, group orders, login rate limiting.
- Chat text streams, but tool results are not.

## Evals
`npm run eval [count]` runs the sample intents end to end on an in-memory database and writes `evals/RESULTS.md`. Cost is estimated at list prices. The first 25 intents contain only 13 distinct requests.

## Eval results
# Eval results (gemini-3.5-flash-lite)

- Completed: 25/25 (runs that hit API errors are excluded)
- Task success: 25/25
- Constraint violations: 0
- Average tool calls: 5.8
- Average latency: 16.6 s (includes retry waits)
- Average cost: $0.00324 at $0.3/$2.5 per million tokens

The first 25 intents hold only 13 distinct requests. "refuse or alternative" cases pass on having no violation; read those replies by hand.
Opening hours are widened for the eval.


