-- Sales a manager adds for a promoter who missed one: who added it, and why.
alter table public.pp_sales
  add column if not exists added_by uuid references public.users(id),
  add column if not exists added_reason text;
