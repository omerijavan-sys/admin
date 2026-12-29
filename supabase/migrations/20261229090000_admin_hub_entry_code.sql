-- Aurora Admin entry code. Asked before sign-in; only the main admin can set or change it.
-- The code is stored only as a bcrypt hash, checked here, never sent to the page, and tries are rate-limited.
-- A right code gives a 12-hour pass that the page sends as the x-admin-gate header. Every admin_hub_* function
-- (through _admin_hub_need) and admin_hub_me refuse without a valid pass once a code is set.
-- Until a code is set, nothing changes, and the main admin is asked to set one after signing in.

create table if not exists public.admin_hub_gate (
  id int primary key default 1 check (id = 1),
  code_hash text,
  updated_at timestamptz,
  updated_by uuid
);
insert into public.admin_hub_gate (id) values (1) on conflict (id) do nothing;

create table if not exists public.admin_hub_gate_passes (
  pass_hash text primary key,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index if not exists admin_hub_gate_passes_exp_idx on public.admin_hub_gate_passes (expires_at);

create table if not exists public.admin_hub_gate_tries (
  id bigserial primary key,
  ip text not null,
  ok boolean not null,
  at timestamptz not null default now()
);
create index if not exists admin_hub_gate_tries_at_idx on public.admin_hub_gate_tries (at);

alter table public.admin_hub_gate enable row level security;
alter table public.admin_hub_gate_passes enable row level security;
alter table public.admin_hub_gate_tries enable row level security;
revoke all on public.admin_hub_gate, public.admin_hub_gate_passes, public.admin_hub_gate_tries from anon, authenticated;
revoke all on sequence public.admin_hub_gate_tries_id_seq from anon, authenticated;

create or replace function public._admin_hub_ip()
returns text language sql stable set search_path = public as $$
  select coalesce(
    nullif(btrim(split_part(coalesce(current_setting('request.headers', true), '{}')::json ->> 'x-forwarded-for', ',', 1)), ''),
    nullif(coalesce(current_setting('request.headers', true), '{}')::json ->> 'cf-connecting-ip', ''),
    'unknown')
$$;

create or replace function public._admin_hub_gate_ok()
returns boolean language plpgsql stable security definer set search_path = public, extensions as $$
declare _pass text := nullif(coalesce(current_setting('request.headers', true), '{}')::json ->> 'x-admin-gate', '');
begin
  if (select code_hash from public.admin_hub_gate where id = 1) is null then return true; end if;
  if _pass is null or length(_pass) > 200 then return false; end if;
  return exists (select 1 from public.admin_hub_gate_passes
                 where pass_hash = encode(extensions.digest(_pass, 'sha256'), 'hex') and expires_at > now());
end $$;

-- Anyone may ask whether a code is set (the page needs this before sign-in).
create or replace function public.admin_hub_gate_status()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('set', (select code_hash is not null from public.admin_hub_gate where id = 1),
                            'pass_ok', public._admin_hub_gate_ok())
$$;

-- Check an entry code. Wrong codes are counted: 5 per address or 30 in all within 15 minutes stops tries for a while.
create or replace function public.admin_hub_gate_enter(_code text)
returns jsonb language plpgsql volatile security definer set search_path = public, extensions as $$
declare _ip text := public._admin_hub_ip(); _hash text; _pass text; _until timestamptz := now() + interval '12 hours';
begin
  select code_hash into _hash from public.admin_hub_gate where id = 1;
  if _hash is null then return jsonb_build_object('ok', true, 'set', false); end if;
  delete from public.admin_hub_gate_tries where at < now() - interval '1 day';
  delete from public.admin_hub_gate_passes where expires_at < now();
  if (select count(*) from public.admin_hub_gate_tries where ip = _ip and not ok and at > now() - interval '15 minutes') >= 5
     or (select count(*) from public.admin_hub_gate_tries where not ok and at > now() - interval '15 minutes') >= 30 then
    return jsonb_build_object('ok', false, 'error', 'Too many wrong codes. Wait 15 minutes and try again.');
  end if;
  if _code is null or length(_code) > 64 or extensions.crypt(_code, _hash) <> _hash then
    insert into public.admin_hub_gate_tries (ip, ok) values (_ip, false);
    return jsonb_build_object('ok', false, 'error', 'That entry code isn’t right.');
  end if;
  insert into public.admin_hub_gate_tries (ip, ok) values (_ip, true);
  _pass := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.admin_hub_gate_passes (pass_hash, expires_at) values (encode(extensions.digest(_pass, 'sha256'), 'hex'), _until);
  return jsonb_build_object('ok', true, 'set', true, 'pass', _pass, 'expires_at', _until);
end $$;

-- Main admin only: set or change the code. Every earlier pass stops working; the main admin gets a new one.
create or replace function public.admin_hub_gate_set(_code text)
returns jsonb language plpgsql volatile security definer set search_path = public, extensions as $$
declare _lvl text := public._admin_hub_need(true); _c text := btrim(coalesce(_code, '')); _pass text; _until timestamptz := now() + interval '12 hours';
begin
  if _lvl <> 'main' then raise exception 'Only the main admin can change the entry code' using errcode = '42501'; end if;
  if length(_c) < 4 or length(_c) > 64 then raise exception 'Use 4 to 64 characters' using errcode = '22023'; end if;
  update public.admin_hub_gate set code_hash = extensions.crypt(_c, extensions.gen_salt('bf', 10)), updated_at = now(), updated_by = auth.uid() where id = 1;
  delete from public.admin_hub_gate_passes;
  _pass := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.admin_hub_gate_passes (pass_hash, expires_at) values (encode(extensions.digest(_pass, 'sha256'), 'hex'), _until);
  perform public._admin_hub_write('admin', 'entry_code_changed', null, null, '{}'::jsonb);
  return jsonb_build_object('pass', _pass, 'expires_at', _until);
end $$;

-- The same checks as before, plus the entry code pass.
create or replace function public._admin_hub_need(_full boolean)
returns text language plpgsql stable security definer set search_path = public as $$
declare _lvl text := public._admin_hub_level(auth.uid());
begin
  if _lvl is null then raise exception 'Only Primegram admins and minor admins can use the admin app' using errcode = '42501'; end if;
  if _full and _lvl = 'minor' then raise exception 'Only full admins can do this' using errcode = '42501'; end if;
  if coalesce(auth.jwt() ->> 'is_anonymous', 'false')::boolean then raise exception 'Sign in with your account' using errcode = '42501'; end if;
  if not public._admin_hub_gate_ok() then raise exception 'ENTRY_CODE_NEEDED' using errcode = '42501'; end if;
  return _lvl;
end $$;

create or replace function public.admin_hub_me()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare _uid uuid := auth.uid(); _lvl text := public._admin_hub_level(auth.uid()); p record;
begin
  if _lvl is null or coalesce(auth.jwt() ->> 'is_anonymous', 'false')::boolean then return null; end if;
  if not public._admin_hub_gate_ok() then raise exception 'ENTRY_CODE_NEEDED' using errcode = '42501'; end if;
  select username, display_name, avatar_url into p from public.profiles where user_id = _uid;
  return jsonb_build_object(
    'user_id', _uid, 'level', _lvl, 'username', p.username, 'display_name', p.display_name, 'avatar_url', p.avatar_url,
    'pixel_role', (select role from pixel.admin_users where user_id = _uid),
    'aal', coalesce(auth.jwt() ->> 'aal', 'aal1'),
    'entry_code_set', (select code_hash is not null from public.admin_hub_gate where id = 1));
end $$;

revoke all on function public._admin_hub_ip(), public._admin_hub_gate_ok() from public, anon, authenticated;
revoke all on function public.admin_hub_gate_status(), public.admin_hub_gate_enter(text), public.admin_hub_gate_set(text) from public;
grant execute on function public.admin_hub_gate_status(), public.admin_hub_gate_enter(text) to anon, authenticated;
grant execute on function public.admin_hub_gate_set(text) to authenticated;

-- (applied as admin_hub_entry_code_ip) Prefer the address Cloudflare sets; a visitor can't fake it.
create or replace function public._admin_hub_ip()
returns text language sql stable set search_path = public as $$
  select coalesce(
    nullif(coalesce(current_setting('request.headers', true), '{}')::json ->> 'cf-connecting-ip', ''),
    nullif(coalesce(current_setting('request.headers', true), '{}')::json ->> 'x-real-ip', ''),
    nullif(btrim(split_part(coalesce(current_setting('request.headers', true), '{}')::json ->> 'x-forwarded-for', ',', 1)), ''),
    'unknown')
$$;
revoke all on function public._admin_hub_ip() from public, anon, authenticated;
