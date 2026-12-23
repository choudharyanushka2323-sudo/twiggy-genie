create table users(id uuid primary key default gen_random_uuid(), email text unique, password_hash text, token_hash text unique not null,
 diet text not null check(diet in('veg','jain','eggetarian','nonveg')), allergens text[] not null default '{}',
 city text not null, address text, lat float8 not null, lng float8 not null, budget int not null check(budget>0));
create table restaurants(id text primary key, name text, city text, cuisine text, description text, lat float8, lng float8, rating float8, open_hours text, is_open bool, price_band int);
create table dishes(id text primary key, restaurant_id text references restaurants, name text, veg_type text, jain_friendly bool, spice_level int, allergens text[], price int, prep_minutes int, rating float8);
create table cart_items(user_id uuid references users, dish_id text references dishes, qty int check(qty between 1 and 50), primary key(user_id,dish_id));
create table confirmations(id uuid primary key default gen_random_uuid(), user_id uuid not null references users, cart_hash text not null, total int not null, expires_at timestamptz not null, used_at timestamptz);
create table orders(id uuid primary key default gen_random_uuid(), user_id uuid not null references users, confirmation_id uuid unique not null references confirmations,
 items jsonb not null, total int not null, status text not null default 'PLACED', created_at timestamptz default now());
create table if not exists sessions(token_hash text primary key, user_id uuid not null references users on delete cascade, created_at timestamptz default now());
