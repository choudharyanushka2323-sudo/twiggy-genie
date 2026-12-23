import express from 'express'; import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { previewOrder, placeOrder, type DB } from '../core/orders.ts';
import * as shop from '../core/shop.ts';
import { createEvalUser } from './evalToken.ts';
import { rest } from './rest.ts';
import { bearer, userIdFromToken } from './users.ts';
export type WithDb = <T>(fn: (db: DB) => Promise<T>) => Promise<T>;

const dish = z.object({dish_id: z.string(), name: z.string(), price: z.number(), spice_level: z.number(), allergens: z.array(z.string()), eta_minutes: z.number()});
const items = z.array(z.object({dish_id: z.string(), name: z.string(), qty: z.number(), price: z.number()}));
const cart = {items, total: z.number()};
const order = {order_id: z.string(), status: z.string(), total: z.number()};
const profile = z.object({diet: z.enum(['veg','jain','eggetarian','nonveg']), allergens: z.array(z.string()).default([]), city: z.string(), budget: z.number().int().positive().default(500)});

function mcp(withDb: WithDb, uid: string) {
  const s = new McpServer({name: 'twiggy', version: '0.1.0'});
  const tool = (name: string, description: string, inputSchema: z.ZodRawShape, outputSchema: z.ZodRawShape, run: (db: DB, a: any) => Promise<any>) =>
    s.registerTool(name, {description, inputSchema, outputSchema}, async (a: any) => {
      try {
        const out = await withDb(db => run(db, a));
        return {content: [{type: 'text' as const, text: JSON.stringify(out)}], structuredContent: out};
      } catch (e: any) {
        const safe = /^[A-Z_]+(:|$)/.test(e.message) ? e.message : 'INTERNAL_ERROR';
        return {content: [{type: 'text' as const, text: safe}], isError: true};
      }
    });
  const opt = <T extends z.ZodTypeAny>(t: T) => t.optional();
  tool('search_restaurants', 'Find open restaurants and safe dishes for this user', {query: opt(z.string()), cuisine: opt(z.string()), veg_only: opt(z.boolean()), max_price: opt(z.number()), min_rating: opt(z.number()), min_spice: opt(z.number()), max_eta_minutes: opt(z.number())},
    {restaurants: z.array(z.object({restaurant_id: z.string(), name: z.string(), cuisine: z.string(), rating: z.number(), dishes: z.array(dish)}))}, (db, a) => shop.search(db, uid, a));
  tool('get_menu', 'Menu, filtered to the user diet and allergens', {restaurant_id: z.string()}, {restaurant_id: z.string(), name: z.string(), open: z.boolean(), dishes: z.array(dish)}, (db, a) => shop.menu(db, uid, a.restaurant_id));
  tool('add_to_cart', 'Set the quantity of a dish (0 removes it)', {dish_id: z.string(), quantity: z.number().int().min(0).max(50).default(1), replace_cart: opt(z.boolean())}, cart, (db, a) => shop.setItem(db, uid, a.dish_id, a.quantity, a.replace_cart));
  tool('view_cart', 'Show the cart', {}, cart, db => shop.viewCart(db, uid));
  tool('preview_order', 'Preview the order. Show it to the user and wait for a yes before place_order', {}, {confirmation_id: z.string(), items, total: z.number(), over_budget: z.boolean(), needs_extra_confirmation: z.boolean(), extra_confirmation_reason: z.string().nullable(), budget: z.number()}, db => previewOrder(db, uid));
  tool('place_order', 'Place a previewed order, only after the user says yes. If the preview needs_extra_confirmation (over \u20b92,000 or over budget), also ask again and pass confirm_large_order', {confirmation_id: z.string().uuid(), confirm_large_order: opt(z.boolean())}, order,
    async (db, a) => { const o = await placeOrder(db, uid, a.confirmation_id, a.confirm_large_order); return {order_id: o.id, status: o.status, total: o.total}; });
  tool('track_order', 'Order status', {order_id: z.string().uuid()}, order, (db, a) => shop.track(db, uid, a.order_id));
  tool('cancel_order', 'Cancel before preparation starts', {order_id: z.string().uuid()}, order, (db, a) => shop.cancel(db, uid, a.order_id));
  return s;
}
export function createApp(withDb: WithDb) {
  const app = express(); app.use(express.json());
  app.post('/api/eval/token', async (req, res) => {
    try { const p = profile.parse(req.body); res.json(await withDb(db => createEvalUser(db, p))); }
    catch { res.status(400).json({error: 'INVALID_PROFILE'}); }
  });
  rest(app, withDb);
  app.all('/mcp', async (req, res) => {
    try {
      const id = await withDb(db => userIdFromToken(db, bearer(req)));
      if (!id) return void res.status(401).json({error: 'UNAUTHORIZED'});
      if (req.method !== 'POST') return void res.status(405).end();
      const server = mcp(withDb, id);
      const transport = new StreamableHTTPServerTransport({sessionIdGenerator: undefined});
      res.on('close', () => server.close());
      await server.connect(transport); await transport.handleRequest(req, res, req.body);
    } catch (e) { console.error(e); if (!res.headersSent) res.status(500).end(); }
  });
  return app;
}
