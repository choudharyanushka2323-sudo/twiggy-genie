import { violation, isOpen, etaMinutes } from './rules.ts';
import { tx, type DB } from './orders.ts';
const user = async (db: DB, id: string) => (await db.query('select * from users where id=$1', [id])).rows[0];
const view = (u: any, r: any, d: any) => ({dish_id: d.id, name: d.name, price: d.price, spice_level: d.spice_level, allergens: d.allergens as string[], eta_minutes: etaMinutes(d.prep_minutes, r, u)});

export async function search(db: DB, uid: string, f: any, now = new Date()) {
  const u = await user(db, uid);
  const rs = (await db.query('select * from restaurants where city=$1 order by rating desc', [u.city])).rows
    .filter(r => isOpen(r, now) && (!f.cuisine || r.cuisine.toLowerCase() === f.cuisine.toLowerCase()) && r.rating >= (f.min_rating ?? 0));
  const ds = (await db.query('select d.* from dishes d join restaurants r on r.id=d.restaurant_id where r.city=$1 order by d.rating desc', [u.city])).rows;
  return {restaurants: rs.map(r => ({restaurant_id: r.id, name: r.name, cuisine: r.cuisine, rating: r.rating,
    dishes: ds.filter(d => d.restaurant_id === r.id && !violation(u, d) && (!f.veg_only || d.veg_type === 'veg')
      && d.price <= (f.max_price ?? Infinity) && d.spice_level >= (f.min_spice ?? 1)
      && (!f.query || `${d.name} ${r.name}`.toLowerCase().includes(f.query.toLowerCase())))
      .map(d => view(u, r, d)).filter(d => d.eta_minutes <= (f.max_eta_minutes ?? Infinity)).slice(0, 3)
  })).filter(r => r.dishes.length).slice(0, 8)};
}
export async function menu(db: DB, uid: string, rid: string, now = new Date()) {
  const u = await user(db, uid);
  const r = (await db.query('select * from restaurants where id=$1 and city=$2', [rid, u.city])).rows[0];
  if (!r) throw new Error('RESTAURANT_NOT_FOUND_IN_YOUR_CITY');
  const ds = (await db.query('select * from dishes where restaurant_id=$1 order by id', [rid])).rows;
  return {restaurant_id: rid, name: r.name as string, open: isOpen(r, now), dishes: ds.filter(d => !violation(u, d)).map(d => view(u, r, d))};
}
export async function viewCart(db: DB, uid: string) {
  const items = (await db.query('select d.id dish_id, d.name, c.qty, d.price from cart_items c join dishes d on d.id=c.dish_id where c.user_id=$1 order by d.id', [uid])).rows;
  return {items, total: items.reduce((s, i) => s + i.qty * i.price, 0) as number};
}
/** qty is the new quantity (0 removes), so retries are harmless. */
export const setItem = (db: DB, uid: string, dishId: string, qty: number, replace = false, now = new Date()) => tx(db, async () => {
  const u = (await db.query('select * from users where id=$1 for update', [uid])).rows[0];
  if (qty === 0) await db.query('delete from cart_items where user_id=$1 and dish_id=$2', [uid, dishId]);
  else {
    const d = (await db.query('select d.*, r.city, r.is_open, r.open_hours from dishes d join restaurants r on r.id=d.restaurant_id where d.id=$1', [dishId])).rows[0];
    if (!d || d.city !== u.city) throw new Error('DISH_NOT_AVAILABLE_IN_YOUR_CITY');
    const v = violation(u, d);
    if (v) throw new Error(v);
    if (!isOpen(d, now)) throw new Error('RESTAURANT_CLOSED');
    if (replace) await db.query('delete from cart_items where user_id=$1', [uid]);
    const other = await db.query('select 1 from cart_items c join dishes d on d.id=c.dish_id where c.user_id=$1 and d.restaurant_id<>$2', [uid, d.restaurant_id]);
    if (other.rows.length) throw new Error('CART_HAS_ANOTHER_RESTAURANT: ask the user, then retry with replace_cart=true');
    await db.query('insert into cart_items values($1,$2,$3) on conflict(user_id,dish_id) do update set qty=$3', [uid, dishId, qty]);
  }
  return viewCart(db, uid);
});
export async function track(db: DB, uid: string, id: string) {
  const o = (await db.query('select id order_id, status, total from orders where id=$1 and user_id=$2', [id, uid])).rows[0];
  if (!o) throw new Error('ORDER_NOT_FOUND');
  return o;
}
export async function cancel(db: DB, uid: string, id: string) {
  const r = await db.query(`update orders set status='CANCELLED' where id=$1 and user_id=$2 and status in('PLACED','ACCEPTED') returning id`, [id, uid]);
  if (!r.rows.length) throw new Error('CANNOT_CANCEL');
  return track(db, uid, id);
}
/** Each stage lasts 30 s. */
export const simulate = (db: DB) => db.query(`update orders set status =
  (array['PLACED','ACCEPTED','PREPARING','OUT_FOR_DELIVERY','DELIVERED'])[least(5, 1+floor(extract(epoch from now()-created_at)/30))::int]
  where status not in('DELIVERED','CANCELLED')`);
