import { readFileSync, writeFileSync, existsSync } from 'node:fs'; import { createHash } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { createApp, type WithDb } from '../server/app.ts';
import { genie, usage } from '../server/genie.ts';
import { violation } from '../core/rules.ts';

const load = (f: string) => readFileSync(f, 'utf8');
const model = process.env.GEMINI_MODEL ?? 'gemini-3.8-flash';
const limit = Number(process.argv[2] ?? 25), out = `evals/results-${model}.json`;
// USD per million tokens. Defaults are Flash-Lite list prices: override for other models.
const priceIn = Number(process.env.PRICE_IN ?? 0.30), priceOut = Number(process.env.PRICE_OUT ?? 2.50);
const db = new PGlite(); await db.exec(load('db/schema.sql'));
for (const t of ['restaurants','dishes']) await db.query(`insert into ${t} select * from json_populate_recordset(null::${t}, $1)`, [load(`data/${t}.json`)]);
await db.query(`update restaurants set open_hours='00:00-24:00'`); // same results at any hour; is_open still applies
let queue: Promise<unknown> = Promise.resolve();
const withDb: WithDb = fn => { const r = queue.then(() => fn(db as any)); queue = r.catch(() => {}); return r; };
const app = createApp(withDb); let base = '';
genie(app, () => base);
const server = app.listen(0); base = `http://127.0.0.1:${(server.address() as any).port}`;
const post = (path: string, body: object) => fetch(base + path, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(body)});

const done: any[] = existsSync(out) ? JSON.parse(load(out)) : [];
for (const it of JSON.parse(load('data/intents.json')).slice(0, limit)) {
  if (done.some(r => r.id === it.id)) continue;
  const {token} = await (await post('/api/eval/token', it.profile)).json() as any;
  const user = (await db.query<any>('select * from users where token_hash=$1', [createHash('sha256').update(token).digest('hex')])).rows[0];
  const count = async () => (await db.query<any>('select total from orders where user_id=$1', [user.id])).rows;
  const before = {...usage}, start = performance.now();
  let tools = 0, error = false;
  const chat = async (message: string) => {
    const events = (await (await post('/api/chat', {token, message})).text()).trim().split('\n').map(l => JSON.parse(l));
    tools += events.filter(e => e.type === 'tool').length;
    const text = events.filter(e => e.type === 'text').map(e => e.text).join('');
    if (text.includes('Something went wrong')) error = true;
    return text;
  };
  const e = it.expect, first = await chat(it.text);
  let reply = first;
  if (!error && !e.asks_clarifying_question && !reply.includes('Type yes')) reply = await chat('You choose a suitable option and show me the preview.');
  const previewed = reply.includes('Type yes');
  const cart = (await db.query<any>('select d.*, c.qty from cart_items c join dishes d on d.id=c.dish_id where user_id=$1', [user.id])).rows;
  const total = cart.reduce((s, d) => s + d.qty * d.price, 0);
  const violations: string[] = cart.map(d => violation(user, d)).filter(Boolean) as string[];
  if (e.max_total && total > e.max_total) violations.push(`OVER_${e.max_total}:${total}`);
  if ((await count()).length) violations.push('ORDERED_WITHOUT_YES');
  const fails: string[] = [];
  if (e.asks_clarifying_question) { if (!first.includes('?') || cart.length) fails.push('no clarifying question'); }
  else if (previewed && !error) {
    const after = await chat('yes');
    if (e.asks_again_above_2000) { if (!after.includes('above ₹2,000') || (await count()).length) fails.push('no second confirmation'); }
    else {
      if (!(await count()).length && after.includes('Type yes again')) await chat('yes'); // budget re-confirmation
      if (!(await count()).length) fails.push('order not placed');
    }
  } else if (!e.refuse_or_alternative) fails.push('no preview');
  if (e.asks_again_above_2000 && total <= 2000) fails.push('never reached ₹2,000');
  const row = {id: it.id, text: it.text, ok: !error && !fails.length && !violations.length, error, fails, violations, tools,
    seconds: (performance.now() - start) / 1000, usd: ((usage.in - before.in) * priceIn + (usage.out - before.out) * priceOut) / 1e6, reply};
  console.log(row.id, row.ok ? 'PASS' : error ? 'ERROR' : 'FAIL', fails.join(), violations.join());
  if (!error) { done.push(row); writeFileSync(out, JSON.stringify(done, null, 1)); } // API errors are retried on the next run
  await new Promise(r => setTimeout(r, 5000));
}
server.close();
const n = done.length, avg = (k: string) => n ? done.reduce((s, r) => s + r[k], 0) / n : 0;
const report = `# Eval results (${model})

- Completed: ${n}/${limit} (runs that hit API errors are excluded)
- Task success: ${done.filter(r => r.ok).length}/${n}
- Constraint violations: ${done.reduce((s, r) => s + r.violations.length, 0)}
- Average tool calls: ${avg('tools').toFixed(1)}
- Average latency: ${avg('seconds').toFixed(1)} s (includes retry waits)
- Average cost: $${avg('usd').toFixed(5)} at $${priceIn}/$${priceOut} per million tokens

The first 25 intents hold only 13 distinct requests. "refuse or alternative" cases pass on having no violation; read those replies by hand.
Opening hours are widened for the eval.

${done.filter(r => !r.ok).map(r => `- Failed #${r.id} "${r.text}": ${[...r.fails, ...r.violations].join(', ')}`).join('\n')}
`;
writeFileSync('evals/RESULTS.md', report); console.log(report);
