-- Phase I domain model (LeChef) — attributes and relationships as drawn
-- Run once in the Supabase SQL editor.

create type account_role as enum (
  'client',
  'admin',
  'courier',
  'restaurant_manager'
);

create table account (
  id uuid primary key default gen_random_uuid(),
  username text not null unique,
  "passwordHash" text not null,
  role account_role not null
);

create table session (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references account(id) on delete cascade,
  "startedAt" timestamptz not null default now(),
  "endedAt" timestamptz
);

create table "RestaurantCatalog" (
  id uuid primary key default gen_random_uuid()
);

create table restaurant (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  type text not null,
  catalog_id uuid not null references "RestaurantCatalog"(id),
  manager_id uuid not null references account(id)
);

create table "OrderHistory" (
  id uuid primary key default gen_random_uuid()
);

create table "order" (
  id uuid primary key default gen_random_uuid(),
  items text not null,
  address text not null,
  time timestamptz not null,
  client_id uuid not null references account(id),
  restaurant_id uuid not null references restaurant(id),
  catalog_id uuid not null references "RestaurantCatalog"(id),
  history_id uuid not null references "OrderHistory"(id)
);

-- Courier * -- deliver -- * Order
create table order_courier (
  order_id uuid not null references "order"(id) on delete cascade,
  courier_id uuid not null references account(id),
  primary key (order_id, courier_id)
);

create table ledger (
  id uuid primary key default gen_random_uuid(),
  balance numeric not null default 0
);

create table payment (
  id uuid primary key default gen_random_uuid(),
  ammount numeric not null,
  ledger_id uuid not null unique references ledger(id),
  client_id uuid not null references account(id),
  order_id uuid not null unique references "order"(id)
);

create table quote (
  id uuid primary key default gen_random_uuid(),
  fee numeric not null,
  ledger_id uuid not null references ledger(id),
  client_id uuid not null references account(id)
);
