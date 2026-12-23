import {test} from 'node:test'; import assert from 'node:assert/strict'; import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {previewOrder, placeOrder} from '../core/orders.ts'; import {createEvalUser} from '../server/evalToken.ts'; import {isOpen} from '../core/rules.ts';
test('over-budget orders need extra confirmation', async () => {
  const db = new PGlite(); await db.exec(readFileSync('db/schema.sql','utf8'));
  for (const t of ['restaurants','dishes']) await db.query(`insert into ${t} select * from json_populate_recordset(null::${t}, $1)`, [readFileSync(`data/${t}.json`,'utf8')]);
  await createEvalUser(db, {diet:'veg', allergens:[], city:'Bengaluru', budget:100});
  const u = (await db.query<any>('select id from users')).rows[0].id;
  const d = (await db.query<any>(`select d.id from dishes d join restaurants r on r.id=d.restaurant_id where r.city='Bengaluru' and r.is_open and d.veg_type='veg' and d.price between 150 and 400 limit 1`)).rows[0].id;
  await db.query('insert into cart_items values($1,$2,1)', [u, d]);
  const p = await previewOrder(db, u);
  assert.equal(p.extra_confirmation_reason, 'OVER_BUDGET');
  await assert.rejects(placeOrder(db, u, p.confirmation_id, false), /EXTRA_CONFIRMATION/);
  assert.equal((await placeOrder(db, u, p.confirmation_id, true)).status, 'PLACED');
});
test('opening hours only count when enforced', () => {
  const r = {is_open: true, open_hours: '10:00-23:00'}, night = new Date('2026-12-21T03:00:00+05:30');
  delete process.env.ENFORCE_HOURS; assert.equal(isOpen(r, night), true);
  process.env.ENFORCE_HOURS = 'true'; assert.equal(isOpen(r, night), false);
  assert.equal(isOpen({...r, is_open: false}, new Date('2026-12-21T12:00:00+05:30')), false);
  delete process.env.ENFORCE_HOURS;
});
