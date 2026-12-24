# Architecture

```
Browser (Genie page) ──> /api/chat ──> Genie agent ──┐
                                                     ├─> MCP client ──> /mcp ──┐
Other MCP clients (Claude, Inspector) ───────────────┘                         ├─> core (rules, shop, orders) ──> Postgres
REST API clients ──> /api/* ───────────────────────────────────────────────────┘
```

One Express app. `core/` holds every rule (diet, allergens, ETA, opening hours, cart, preview, placement). MCP tools, REST routes and Genie only call `core/`, so a rule cannot be skipped by choosing a different door. Genie reaches the same `/mcp` as outside clients, so it exercises the same tools the hidden tests do.

## Data model
`users` (profile, scrypt password hash, token hash), `sessions` (login tokens, hashed), `restaurants`, `dishes`, `cart_items`, `confirmations`, `orders`. Every cart, confirmation and order row carries `user_id`, and every query filters on it. A test checks that a second user gets 404 on someone else's order.

## Why the confirmation id lives in code
A prompt is a request, not a guarantee. `preview_order` stores a row binding the id to the user, a hash of the cart lines and delivery location, and the total, with a 5 minute expiry. `place_order` re-validates the cart (and needs an extra confirmation flag above ₹2,000 or over the user's budget), then consumes the id with one `UPDATE ... WHERE used_at IS NULL AND expires_at > now() AND cart_hash = ...` inside the same transaction that inserts the order. So an id cannot be forged, reused, used after expiry, used by another user, or used after the cart changed, even if a model misbehaves.

## How the agent decides to ask or act
The system prompt says: ask exactly one short question when the request is too vague to act on, otherwise act. Code backs this where it matters: the model is never given `place_order`, and a typed "yes" is handled by the server, which places the order only when a preview is pending. Any other message clears the pending preview. The preview text itself is written by code from the tool result, not by the model.

## Prompt injection
Restaurant descriptions (some contain injected instructions) are never returned by any tool, search matches dish and restaurant names only, and the prompt tells the model that tool results are data. The safety rules do not depend on the model ignoring text.

## Security
Passwords use scrypt with a per-user salt. Tokens are random, only their SHA-256 is stored. Login uses the same error for unknown email and wrong password. Secrets live in environment variables, not in the repo.

## Concurrency
Cart changes and placement lock the user's row, so two requests cannot place the same cart twice.

## One eval failure
In my first full run, intent 20, "a dessert under 150", failed with "no preview". The agent said no dessert was available and offered street food. I checked the data: the 21 dishes at ₹150 or less that are safe for that user (veg, tree-nut allergy, Mumbai) in open restaurants are all street food. So the agent was right and my scorer, which requires a preview, was too strict. I did not change the scorer. In the final run (25/25) the model picked a street food alternative and previewed it, so the case passed. That pass depends on model behaviour, not on a scorer fix. Results vary between runs, and the 25 intents contain only 13 distinct requests, so 25/25 overstates coverage.

An earlier fix: reading the intents showed that search matched dish names only, so "order from <restaurant>" could not find anything. Search now also matches restaurant names.

## Trade-offs
Opening hours (IST) are only enforced with `ENFORCE_HOURS=true`; by default a restaurant is open when its `is_open` flag is true. Delivery ETA is prep time plus 3 minutes per straight-line kilometre. Genie uses Gemini on a free tier, so it can hit rate limits; calls are retried with backoff.
