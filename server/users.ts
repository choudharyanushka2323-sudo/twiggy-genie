import { randomBytes, createHash, scryptSync, timingSafeEqual } from 'node:crypto';
import { normalizeAllergens } from '../core/rules.ts';
import type { DB } from '../core/orders.ts';
export const sha = (t: string) => createHash('sha256').update(t).digest('hex');
const hashPw = (pw: string, salt = randomBytes(16).toString('hex')) => `${salt}:${scryptSync(pw, salt, 32).toString('hex')}`;
const DUMMY = hashPw('not-a-real-password');
function checkPw(pw: string, stored: string) {
  const [salt, key] = stored.split(':'); const a = Buffer.from(key, 'hex'), b = scryptSync(pw, salt, 32);
  return a.length === b.length && timingSafeEqual(a, b);
}
export const bearer = (req: any): string => req.headers.authorization?.match(/^Bearer (.+)$/)?.[1] ?? '';
export async function userIdFromToken(db: DB, token: string): Promise<string | undefined> {
  if (!token) return;
  return (await db.query('select id from users where token_hash=$1 union select user_id from sessions where token_hash=$1', [sha(token)])).rows[0]?.id;
}
async function centre(db: DB, city: string) {
  const c = (await db.query('select avg(lat) lat, avg(lng) lng from restaurants where city=$1', [city])).rows[0];
  if (c.lat == null) throw new Error('UNKNOWN_CITY');
  return c;
}
export async function createUser(db: DB, p: any, creds?: {email: string, password: string}) {
  const c = await centre(db, p.city), token = randomBytes(32).toString('base64url');
  try {
    await db.query('insert into users(email,password_hash,address,token_hash,diet,allergens,city,lat,lng,budget) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
      [creds?.email.toLowerCase() ?? null, creds ? hashPw(creds.password) : null, p.address ?? null, sha(token), p.diet, normalizeAllergens(p.allergens ?? []), p.city, c.lat, c.lng, p.budget ?? 500]);
  } catch (e: any) { throw new Error(e.code === '23505' ? 'EMAIL_TAKEN' : e.message); }
  return {token};
}
export async function login(db: DB, email: string, password: string) {
  const u = (await db.query('select id, password_hash from users where email=$1', [email.toLowerCase()])).rows[0];
  const ok = checkPw(password, u?.password_hash ?? DUMMY);
  if (!u || !ok) throw new Error('UNAUTHORIZED');
  const token = randomBytes(32).toString('base64url');
  await db.query('insert into sessions(token_hash,user_id) values($1,$2)', [sha(token), u.id]);
  return {token};
}
export const profileOf = async (db: DB, id: string) =>
  (await db.query('select email, address, diet, allergens, city, budget from users where id=$1', [id])).rows[0];
export async function updateProfile(db: DB, id: string, p: any) {
  const cur = (await db.query('select * from users where id=$1', [id])).rows[0], n = {...cur, ...p};
  const c = p.city ? await centre(db, p.city) : cur;
  await db.query('update users set address=$2, diet=$3, allergens=$4, city=$5, lat=$6, lng=$7, budget=$8 where id=$1',
    [id, n.address, n.diet, p.allergens ? normalizeAllergens(p.allergens) : cur.allergens, n.city, c.lat, c.lng, n.budget]);
  return profileOf(db, id);
}
