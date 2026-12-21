-- รันใน Supabase SQL Editor (หรือผ่าน pgAdmin) หนึ่งครั้ง
create table if not exists public.user_progress (
  user_id uuid primary key references auth.users(id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.user_progress enable row level security;

drop policy if exists "own progress select" on public.user_progress;
drop policy if exists "own progress insert" on public.user_progress;
drop policy if exists "own progress update" on public.user_progress;

create policy "own progress select" on public.user_progress
  for select to authenticated using (auth.uid() = user_id);
create policy "own progress insert" on public.user_progress
  for insert to authenticated with check (auth.uid() = user_id);
create policy "own progress update" on public.user_progress
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

grant select, insert, update on public.user_progress to authenticated;
