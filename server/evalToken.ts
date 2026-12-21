import { randomBytes, createHash } from 'node:crypto';
import { normalizeAllergens } from '../core/rules.ts';
/** Mount as POST /api/eval/token. City centre = mean of that city's restaurants. */
export async function createEvalUser(db: {query(s: string, p?: unknown[]): Promise<{rows:any[]}>}, p: any) {
  const c = (await db.query('select avg(lat) lat, avg(lng) lng from restaurants where city=$1', [p.city])).rows[0];
  if (c.lat == null) throw new Error('UNKNOWN_CITY');
  const token = randomBytes(32).toString('base64url');
  await db.query('insert into users(token_hash,diet,allergens,city,lat,lng,budget) values($1,$2,$3,$4,$5,$6,$7)',
    [createHash('sha256').update(token).digest('hex'), p.diet, normalizeAllergens(p.allergens ?? []), p.city, c.lat, c.lng, p.budget ?? 500]);
  return {token};
}
