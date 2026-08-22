-- Waitlist for Publy early access. Inserts go through the Next.js
-- route handler (service role). Anon has no access.

create table if not exists public.waitlist (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  builder_tool text,
  source text,
  created_at timestamptz not null default now(),
  constraint waitlist_email_key unique (email)
);

create index if not exists waitlist_created_at_idx on public.waitlist (created_at desc);

alter table public.waitlist enable row level security;

revoke all on table public.waitlist from anon, authenticated;
grant all on table public.waitlist to service_role;
