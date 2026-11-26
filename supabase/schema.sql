-- 计算机学院科创快报的数据库
-- 在 Supabase 的 SQL Editor 里整段运行。
--
-- 运行前先做两件事：
-- 1. Authentication → Sign In / Providers → Email，关掉 Confirm email。
--    这样部员注册后马上能投稿，不用先去邮箱点确认。
-- 2. 把文件末尾的 you@smail.nju.edu.cn 改成管理员的真实邮箱。可以写多行。
--
-- 已经注册过、后来才被加进管理员的人，再执行：
--   update public.profiles set role = 'admin'
--   where id = (select id from auth.users where lower(email) = lower('你的邮箱'));

create table if not exists public.admin_emails (
  email text primary key
);

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  name text not null,
  role text not null default 'user' check (role in ('user', 'admin')),
  created_at timestamptz not null default now()
);

create table if not exists public.activities (
  id text primary key,
  title text not null check (char_length(trim(title)) > 0),
  organizer text,
  tags text[] not null default '{}',
  audience text,
  start_text text,
  end_text text,
  deadline_text text,
  place text,
  signup text,
  source_url text,
  highlight text,
  collector text,
  importance int not null check (importance between 1 and 5),
  since_issue int,
  archived boolean not null default false,
  seq bigint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.submissions (
  id text primary key,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  review_note text,
  activity_id text references public.activities (id) on delete set null,
  submitter_id uuid not null references auth.users (id) on delete cascade,
  submitter_email text,
  submitter_name text,
  title text not null check (char_length(trim(title)) > 0),
  organizer text,
  tags text[] not null default '{}',
  audience text,
  start_text text,
  end_text text,
  deadline_text text,
  place text,
  signup text,
  source_url text,
  highlight text,
  collector text,
  importance int not null check (importance between 1 and 5),
  since_issue int,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  reviewed_at timestamptz
);

create table if not exists public.settings (
  key text primary key,
  value text not null
);

create index if not exists submissions_status_idx on public.submissions (status);
create index if not exists submissions_submitter_idx on public.submissions (submitter_id);

alter table public.admin_emails enable row level security;
alter table public.profiles enable row level security;
alter table public.activities enable row level security;
alter table public.submissions enable row level security;
alter table public.settings enable row level security;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin'
  );
$$;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  display_name text;
  assigned text;
begin
  display_name := nullif(trim(coalesce(new.raw_user_meta_data->>'name', '')), '');
  if display_name is null then
    display_name := split_part(new.email, '@', 1);
  end if;
  if exists (
    select 1 from public.admin_emails
    where lower(email) = lower(new.email)
  ) then
    assigned := 'admin';
  else
    assigned := 'user';
  end if;
  insert into public.profiles (id, name, role)
  values (new.id, display_name, assigned)
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.lock_profile_role()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user in ('postgres', 'supabase_admin') then
    return new;
  end if;
  if new.role is distinct from old.role then
    new.role := old.role;
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_lock_role on public.profiles;
create trigger profiles_lock_role
  before update on public.profiles
  for each row execute function public.lock_profile_role();

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists activities_touch on public.activities;
create trigger activities_touch
  before update on public.activities
  for each row execute function public.touch_updated_at();

drop trigger if exists submissions_touch on public.submissions;
create trigger submissions_touch
  before update on public.submissions
  for each row execute function public.touch_updated_at();

create or replace function public.stamp_submission()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  profile_name text;
begin
  if tg_op = 'INSERT' then
    new.submitter_id := auth.uid();
    new.status := 'pending';
    new.activity_id := null;
    new.review_note := null;
    new.reviewed_at := null;
    new.created_at := now();
    select email into new.submitter_email from auth.users where id = auth.uid();
    select name into profile_name from public.profiles where id = auth.uid();
    new.submitter_name := profile_name;
    if not public.is_admin() then
      new.collector := profile_name;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists submissions_stamp on public.submissions;
create trigger submissions_stamp
  before insert on public.submissions
  for each row execute function public.stamp_submission();

create or replace function public.lock_submission_review()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.is_admin() then
    return new;
  end if;
  new.status := old.status;
  new.submitter_id := old.submitter_id;
  new.submitter_email := old.submitter_email;
  new.submitter_name := old.submitter_name;
  new.activity_id := old.activity_id;
  new.review_note := old.review_note;
  new.reviewed_at := old.reviewed_at;
  new.collector := old.collector;
  return new;
end;
$$;

drop trigger if exists submissions_lock_review on public.submissions;
create trigger submissions_lock_review
  before update on public.submissions
  for each row execute function public.lock_submission_review();

drop policy if exists activities_read on public.activities;
drop policy if exists activities_insert on public.activities;
drop policy if exists activities_update on public.activities;
drop policy if exists activities_delete on public.activities;
create policy activities_read on public.activities
  for select using (true);
create policy activities_insert on public.activities
  for insert to authenticated
  with check (public.is_admin());
create policy activities_update on public.activities
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());
create policy activities_delete on public.activities
  for delete to authenticated
  using (public.is_admin());

drop policy if exists profiles_select on public.profiles;
drop policy if exists profiles_update on public.profiles;
create policy profiles_select on public.profiles
  for select to authenticated
  using (id = auth.uid() or public.is_admin());
create policy profiles_update on public.profiles
  for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

drop policy if exists submissions_select on public.submissions;
drop policy if exists submissions_insert on public.submissions;
drop policy if exists submissions_update on public.submissions;
create policy submissions_select on public.submissions
  for select to authenticated
  using (submitter_id = auth.uid() or public.is_admin());
create policy submissions_insert on public.submissions
  for insert to authenticated
  with check (submitter_id = auth.uid() and status = 'pending');
create policy submissions_update on public.submissions
  for update to authenticated
  using (public.is_admin() or (submitter_id = auth.uid() and status = 'pending'))
  with check (public.is_admin() or (submitter_id = auth.uid() and status = 'pending'));

drop policy if exists settings_read on public.settings;
drop policy if exists settings_write on public.settings;
create policy settings_read on public.settings
  for select using (true);
create policy settings_write on public.settings
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

grant select on public.activities to anon, authenticated;
grant insert, update, delete on public.activities to authenticated;
grant select, update on public.profiles to authenticated;
grant select, insert, update on public.submissions to authenticated;
grant select on public.settings to anon, authenticated;
grant insert, update on public.settings to authenticated;

-- ↓↓↓ 改成管理员邮箱后再运行。已经注册的账号不会自动升级，见文件开头的 update。
insert into public.admin_emails (email) values
  ('you@smail.nju.edu.cn')
on conflict do nothing;
