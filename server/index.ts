import pg from 'pg'; import { createApp, type WithDb } from './app.ts'; import { simulate } from '../core/shop.ts';
const pool = new pg.Pool({connectionString: process.env.DATABASE_URL});
pool.on('error', e => console.error(e.message));
const withDb: WithDb = async fn => { const c = await pool.connect(); try { return await fn(c); } finally { c.release(); } };
setInterval(() => withDb(simulate).catch(e => console.error(e.message)), 5000);
const port = Number(process.env.PORT ?? 3000);
createApp(withDb).listen(port, () => console.log(`MCP on http://localhost:${port}/mcp`));
