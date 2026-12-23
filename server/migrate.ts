import pg from 'pg';
const db = new pg.Client({connectionString: process.env.DATABASE_URL});
await db.connect();
await db.query('create table if not exists sessions(token_hash text primary key, user_id uuid not null references users on delete cascade, created_at timestamptz default now())');
await db.end(); console.log('Migrated');
