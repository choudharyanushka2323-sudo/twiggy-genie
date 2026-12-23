import type { Express } from 'express'; import { z } from 'zod';
import { previewOrder, placeOrder } from '../core/orders.ts';
import * as shop from '../core/shop.ts';
import { bearer, userIdFromToken, createUser, login, profileOf, updateProfile } from './users.ts';
import type { WithDb } from './app.ts';

const diet = z.enum(['veg', 'jain', 'eggetarian', 'nonveg']);
const profile = {diet, allergens: z.array(z.string()).default([]), city: z.string().min(1), budget: z.number().int().positive().default(500), address: z.string().max(300).optional()};
const num = z.coerce.number().optional();
const searchQ = z.object({query: z.string().optional(), cuisine: z.string().optional(), veg_only: z.enum(['true', 'false']).transform(v => v === 'true').optional(), max_price: num, min_rating: num, min_spice: num, max_eta_minutes: num});

function status(e: any): number {
  const m = String(e.message), code = /^[A-Z_]+/.exec(m)?.[0] ?? '';
  if (e instanceof z.ZodError) return 400;
  if (code === 'UNAUTHORIZED') return 401;
  if (code.endsWith('NOT_FOUND') || code === 'UNKNOWN_CITY') return 404;
  if (code === 'ALLERGEN' || code === 'DIET') return 422;
  if (code === 'EMAIL_TAKEN') return 409;
  return /^[A-Z_]{4,}/.test(m) ? 409 : /^Unsupported allergen/.test(m) ? 400 : 500;
}
export function rest(app: Express, withDb: WithDb) {
  const open = (fn: (db: any, req: any) => Promise<any>, ok = 200) => async (req: any, res: any) => {
    try { res.status(ok).json(await withDb(db => fn(db, req))); }
    catch (e: any) { const s = status(e); if (s === 500) console.error(e); res.status(s).json({error: s === 500 ? 'INTERNAL_ERROR' : e instanceof z.ZodError ? 'INVALID_INPUT' : e.message}); }
  };
  const authed = (fn: (db: any, uid: string, req: any) => Promise<any>, ok = 200) => open(async (db, req) => {
    const uid = await userIdFromToken(db, bearer(req)); if (!uid) throw new Error('UNAUTHORIZED');
    return fn(db, uid, req);
  }, ok);

  app.post('/api/auth/signup', open((db, req) => {
    const b = z.object({email: z.string().email().max(200), password: z.string().min(8).max(200), ...profile}).parse(req.body);
    return createUser(db, b, {email: b.email, password: b.password});
  }, 201));
  app.post('/api/auth/login', open((db, req) => { const b = z.object({email: z.string(), password: z.string()}).parse(req.body); return login(db, b.email, b.password); }));
  app.get('/api/me', authed((db, uid) => profileOf(db, uid)));
  app.patch('/api/me', authed((db, uid, req) => updateProfile(db, uid, z.object(profile).partial().parse(req.body))));
  app.get('/api/restaurants', authed((db, uid, req) => shop.search(db, uid, searchQ.parse(req.query))));
  app.get('/api/restaurants/:id/menu', authed((db, uid, req) => shop.menu(db, uid, req.params.id)));
  app.get('/api/cart', authed((db, uid) => shop.viewCart(db, uid)));
  app.put('/api/cart/items/:dishId', authed((db, uid, req) => {
    const b = z.object({quantity: z.number().int().min(0).max(50), replace_cart: z.boolean().optional()}).parse(req.body);
    return shop.setItem(db, uid, req.params.dishId, b.quantity, b.replace_cart);
  }));
  app.post('/api/orders/preview', authed((db, uid) => previewOrder(db, uid)));
  app.post('/api/orders', authed(async (db, uid, req) => {
    const b = z.object({confirmation_id: z.string().uuid(), confirm_large_order: z.boolean().optional()}).parse(req.body);
    const o = await placeOrder(db, uid, b.confirmation_id, b.confirm_large_order);
    return {order_id: o.id, status: o.status, total: o.total};
  }, 201));
  app.get('/api/orders/:id', authed((db, uid, req) => shop.track(db, uid, z.string().uuid().parse(req.params.id))));
  app.post('/api/orders/:id/cancel', authed((db, uid, req) => shop.cancel(db, uid, z.string().uuid().parse(req.params.id))));
}
