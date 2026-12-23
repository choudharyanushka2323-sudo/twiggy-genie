import { createHash } from 'node:crypto';
import { violation, isOpen } from './rules.ts';
/** db must be ONE connection (not a pool), so the transaction holds. */
export type DB = { query(sql: string, params?: unknown[]): Promise<{rows: any[]}> };

async function loadCart(db: DB, userId: string, now: Date) {
  const user = (await db.query('select * from users where id=$1 for update', [userId])).rows[0];
  const items = (await db.query(`select c.qty, d.*, r.is_open, r.open_hours, r.city from cart_items c join dishes d on d.id=c.dish_id
    join restaurants r on r.id=d.restaurant_id where c.user_id=$1 order by d.id`, [userId])).rows;
  if (!user || !items.length) throw new Error('EMPTY_CART');
  if (new Set(items.map(i => i.restaurant_id)).size > 1) throw new Error('MULTIPLE_RESTAURANTS');
  for (const i of items) {
    const v = violation(user, i);
    if (v) throw new Error(v);
    if (i.city !== user.city) throw new Error('NOT_DELIVERABLE');
    if (!isOpen(i, now)) throw new Error('RESTAURANT_CLOSED');
  }
  const lines = items.map(i => ({dish_id: i.id, name: i.name, qty: i.qty, price: i.price}));
  const total = lines.reduce((s, l) => s + l.qty * l.price, 0);
  const hash = createHash('sha256').update(JSON.stringify([lines, user.lat, user.lng, user.address])).digest('hex');
  return {user, lines, total, hash};
}
export async function tx<T>(db: DB, fn: () => Promise<T>): Promise<T> {
  await db.query('begin');
  try { const out = await fn(); await db.query('commit'); return out; }
  catch (e) { await db.query('rollback'); throw e; }
}
export const previewOrder = (db: DB, userId: string, now = new Date()) => tx(db, async () => {
  const c = await loadCart(db, userId, now);
  const id = (await db.query('insert into confirmations(user_id,cart_hash,total,expires_at) values($1,$2,$3,$4) returning id',
    [userId, c.hash, c.total, new Date(+now + 5*60_000)])).rows[0].id;
  const reason = c.total > 2000 ? 'LARGE' : c.total > c.user.budget ? 'OVER_BUDGET' : null;
  return {confirmation_id: id as string, items: c.lines, total: c.total, over_budget: c.total > c.user.budget, needs_extra_confirmation: reason !== null, extra_confirmation_reason: reason, budget: c.user.budget as number};
});
export const placeOrder = (db: DB, userId: string, confirmationId: string, largeOrderOk = false, now = new Date()) => tx(db, async () => {
  const c = await loadCart(db, userId, now);
  if ((c.total > 2000 || c.total > c.user.budget) && !largeOrderOk) throw new Error('EXTRA_CONFIRMATION_REQUIRED');
  const used = await db.query(`update confirmations set used_at=$4 where id=$1 and user_id=$2 and cart_hash=$3
    and used_at is null and expires_at>$4 returning id`, [confirmationId, userId, c.hash, now]);
  if (!used.rows.length) throw new Error('INVALID_CONFIRMATION');
  const order = (await db.query('insert into orders(user_id,confirmation_id,items,total) values($1,$2,$3,$4) returning id,status,total',
    [userId, confirmationId, JSON.stringify(c.lines), c.total])).rows[0];
  await db.query('delete from cart_items where user_id=$1', [userId]);
  return order;
});
