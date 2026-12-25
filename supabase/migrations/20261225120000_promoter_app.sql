-- New promoter app: shifts, sales, voice notes, products, targets.
-- Only adds tables. Nothing existing is changed or removed.
-- Every table has RLS on and no policies: only the app's server (service role) can read or write.

create table public.pp_products (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  name text not null,
  price numeric(12, 2) not null default 0 check (price >= 0),
  rate numeric(12, 2) not null default 0 check (rate >= 0),
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table public.pp_store_targets (
  store_id uuid primary key references public.retail_stores(id) on delete cascade,
  revenue_target numeric(14, 2) not null default 0,
  revenue_to_date numeric(14, 2) not null default 0,
  bonus numeric(12, 2) not null default 0
);

create table public.pp_promoter_targets (
  user_id uuid primary key references public.users(id) on delete cascade,
  shift_start text not null default '10:00',
  shift_end text not null default '19:00',
  daily_target integer not null default 0,
  monthly_target integer not null default 0
);

create table public.pp_settings (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  incentive_gate boolean not null default true
);

create table public.pp_consents (
  user_id uuid primary key references public.users(id) on delete cascade,
  agreed_at timestamptz not null default now()
);

create table public.pp_shifts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  store_id uuid not null references public.retail_stores(id),
  store_name text not null,
  work_date date not null,
  check_in_at timestamptz not null default now(),
  check_out_at timestamptz,
  shift_end text not null default '',
  selfie_path text,
  latitude double precision,
  longitude double precision,
  distance_meters integer,
  breaks jsonb not null default '[]'::jsonb,
  auto boolean not null default false,
  auto_reason text not null default '',
  dsr_submitted_at timestamptz,
  dsr_text text,
  dsr_units integer,
  dsr_value numeric(14, 2)
);

-- One open shift per person.
create unique index pp_shifts_one_open_idx on public.pp_shifts(user_id) where check_out_at is null;
create index pp_shifts_tenant_date_idx on public.pp_shifts(tenant_id, work_date);
create index pp_shifts_user_date_idx on public.pp_shifts(user_id, work_date);

create table public.pp_sales (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  shift_id uuid not null references public.pp_shifts(id) on delete cascade,
  product_id uuid references public.pp_products(id),
  work_date date not null,
  name text not null,
  -- Price and incentive rate are copied at the time of sale, so later edits do not rewrite earnings.
  price numeric(12, 2) not null,
  rate numeric(12, 2) not null,
  qty integer not null check (qty between 1 and 99),
  status text not null default 'pending' check (status in ('pending', 'verified', 'rejected')),
  verified_by uuid references public.users(id),
  verified_at timestamptz,
  created_at timestamptz not null default now()
);

create index pp_sales_user_date_idx on public.pp_sales(user_id, work_date);
create index pp_sales_tenant_date_idx on public.pp_sales(tenant_id, work_date);

create table public.pp_voice_notes (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  shift_id uuid not null references public.pp_shifts(id) on delete cascade,
  work_date date not null,
  seconds integer not null default 0,
  path text not null,
  created_at timestamptz not null default now()
);

create index pp_voice_notes_user_date_idx on public.pp_voice_notes(user_id, work_date);

do $$
declare
  t text;
begin
  foreach t in array array[
    'pp_products', 'pp_store_targets', 'pp_promoter_targets', 'pp_settings',
    'pp_consents', 'pp_shifts', 'pp_sales', 'pp_voice_notes'
  ]
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon, authenticated', t);
    execute format('grant all privileges on table public.%I to service_role', t);
  end loop;
end $$;
