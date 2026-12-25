-- Admin hub (the "admin" app on GitHub Pages). Additive only: one log table and role-checked functions.
-- Who gets in: Primegram full admins (user_roles 'admin') and minor admins (user_roles 'moderator'). Nobody else.
-- Every function checks the caller's role itself, so a hidden button is never the only guard.

create table if not exists public.admin_hub_log (
  id uuid primary key default gen_random_uuid(),
  actor uuid not null,
  app text not null,
  action text not null,
  target_user uuid,
  target_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists admin_hub_log_created_idx on public.admin_hub_log (created_at desc);
alter table public.admin_hub_log enable row level security;
revoke all on public.admin_hub_log from anon, authenticated;
grant select on public.admin_hub_log to authenticated;
drop policy if exists "admin hub log: admins read all, minor admins their own" on public.admin_hub_log;
create policy "admin hub log: admins read all, minor admins their own" on public.admin_hub_log
  for select to authenticated
  using (public.has_role((select auth.uid()), 'admin') or (actor = (select auth.uid()) and public.is_minor_admin((select auth.uid()))));

-- 'main' | 'admin' | 'minor' | null for the signed-in caller.
create or replace function public._admin_hub_level(_uid uuid)
returns text language sql stable security definer set search_path = public as $$
  select case
    when _uid is null then null
    when public.is_main_admin(_uid) then 'main'
    when public.has_role(_uid, 'admin') then 'admin'
    when public.is_minor_admin(_uid) then 'minor'
    else null end
$$;

create or replace function public._admin_hub_need(_full boolean)
returns text language plpgsql stable security definer set search_path = public as $$
declare _lvl text := public._admin_hub_level(auth.uid());
begin
  if _lvl is null then raise exception 'Only Primegram admins and minor admins can use the admin app' using errcode = '42501'; end if;
  if _full and _lvl = 'minor' then raise exception 'Only full admins can do this' using errcode = '42501'; end if;
  if coalesce(auth.jwt() ->> 'is_anonymous', 'false')::boolean then raise exception 'Sign in with your account' using errcode = '42501'; end if;
  return _lvl;
end $$;

create or replace function public._admin_hub_write(_app text, _action text, _target uuid, _id text, _details jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.admin_hub_log (actor, app, action, target_user, target_id, details)
    values (auth.uid(), _app, _action, _target, _id, coalesce(_details, '{}'::jsonb));
  begin
    insert into public.security_audit_log (user_id, category, event, details)
      values (auth.uid(), 'admin', 'hub_' || _action, jsonb_build_object('app', _app, 'target', _target, 'id', _id) || coalesce(_details, '{}'::jsonb));
  exception when others then null;
  end;
end $$;

-- Who am I? Used by the sign-in gate. Returns null for anyone who isn't staff.
create or replace function public.admin_hub_me()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare _uid uuid := auth.uid(); _lvl text := public._admin_hub_level(auth.uid()); p record;
begin
  if _lvl is null or coalesce(auth.jwt() ->> 'is_anonymous', 'false')::boolean then return null; end if;
  select username, display_name, avatar_url into p from public.profiles where user_id = _uid;
  return jsonb_build_object(
    'user_id', _uid, 'level', _lvl, 'username', p.username, 'display_name', p.display_name, 'avatar_url', p.avatar_url,
    'pixel_role', (select role from pixel.admin_users where user_id = _uid),
    'aal', coalesce(auth.jwt() ->> 'aal', 'aal1'));
end $$;

create or replace function public.admin_hub_overview()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare _lvl text := public._admin_hub_need(false); _day timestamptz := now() - interval '24 hours'; _out jsonb;
begin
  _out := jsonb_build_object(
    'level', _lvl,
    'primegram', jsonb_build_object(
      'people', (select count(*) from public.profiles),
      'new_24h', (select count(*) from public.profiles where created_at > _day),
      'posts_24h', (select count(*) from public.posts where created_at > _day),
      'reels_24h', (select count(*) from public.reels where created_at > _day),
      'banned', (select count(*) from public.user_bans where expires_at is null or expires_at > now()),
      'open_reports', (select count(*) from public.reports where status in ('pending', 'open')),
      'open_appeals', (select count(*) from public.appeals where status = 'open'),
      'minor_admins', (select count(*) from public.user_roles where role = 'moderator')),
    'pixel', jsonb_build_object(
      'people', (select count(*) from pixel.profiles),
      'open_reports', (select count(*) from pixel.content_reports where status in ('pending', 'reviewing'))),
    'xora', jsonb_build_object(
      'posts', (select count(*) from public.xora_posts),
      'open_reports', (select count(*) from public.xora_reports where status = 'open')));
  if _lvl <> 'minor' then
    _out := _out || jsonb_build_object(
      'primegram_full', jsonb_build_object(
        'pending_verification', (select count(*) from public.verification_requests where status = 'pending'),
        'open_tickets', (select count(*) from public.support_tickets where status is distinct from 'resolved')),
      'aurora_ai', jsonb_build_object(
        'members', (select count(*) from public.ai_accounts),
        'questions_24h', (select count(*) from public.ai_model_turns where at > _day)),
      'store', jsonb_build_object(
        'pending_apps', (select count(*) from public.store_submissions where status = 'pending'),
        'pending_developers', (select count(*) from public.store_developers where status = 'pending')),
      'market', jsonb_build_object(
        'open_disputes', (select count(*) from public.bz_disputes where status not in ('resolved', 'closed', 'rejected'))));
  end if;
  return _out;
end $$;

-- Find Primegram accounts (the same accounts sign in to every app).
create or replace function public.admin_hub_users(_q text default '', _filter text default 'all', _limit int default 40, _offset int default 0)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare _lvl text := public._admin_hub_need(false);
  _like text := '%' || replace(replace(replace(btrim(coalesce(_q, ''), ' @'), '\', '\\'), '%', '\%'), '_', '\_') || '%';
begin
  return coalesce((select jsonb_agg(row_to_json(t)::jsonb) from (
    select p.user_id, p.username, p.display_name, p.avatar_url, p.created_at,
      coalesce(p.is_verified, false) as is_verified, coalesce(p.is_official, false) as is_official,
      p.premium_tier, p.premium_until, p.founding_creator_until,
      case when public.is_main_admin(p.user_id) then 'main' when public.has_role(p.user_id, 'admin') then 'admin'
           when public.is_minor_admin(p.user_id) then 'minor' else null end as staff,
      b.user_id is not null as banned, b.reason as ban_reason, b.expires_at as ban_until,
      (select role from pixel.admin_users a where a.user_id = p.user_id) as pixel_role
    from public.profiles p
    left join public.user_bans b on b.user_id = p.user_id and (b.expires_at is null or b.expires_at > now())
    where (p.username ilike _like or p.display_name ilike _like or p.user_id::text = btrim(coalesce(_q, '')))
      and case _filter when 'banned' then b.user_id is not null
                       when 'staff' then public.is_staff_user(p.user_id)
                       when 'verified' then coalesce(p.is_verified, false)
                       else true end
    order by p.created_at desc, p.user_id
    limit least(greatest(coalesce(_limit, 40), 1), 100) offset greatest(coalesce(_offset, 0), 0)) t), '[]'::jsonb);
end $$;

-- Ban across every app that reads user_bans (Primegram X, XORA, Aurora apps). Minor admins can't touch staff.
create or replace function public.admin_hub_ban(_user uuid, _reason text, _days int default null)
returns void language plpgsql security definer set search_path = public as $$
declare _lvl text := public._admin_hub_need(false); _why text := btrim(coalesce(_reason, ''));
begin
  if _user is null or not exists (select 1 from public.profiles where user_id = _user) then raise exception 'No such account'; end if;
  if _user = auth.uid() then raise exception 'You cannot ban yourself'; end if;
  if public.is_main_admin(_user) then raise exception 'The main admin account cannot be banned'; end if;
  if public.is_staff_user(_user) and _lvl <> 'main' then raise exception 'Only the main admin can ban an admin account'; end if;
  if length(_why) < 3 then raise exception 'Give a reason for the ban'; end if;
  if _days is not null and (_days < 1 or _days > 3650) then raise exception 'Choose 1 to 3650 days, or leave it empty for no end'; end if;
  insert into public.user_bans (user_id, reason, banned_by, banned_at, expires_at)
    values (_user, left(_why, 500), auth.uid(), now(), case when _days is null then null else now() + make_interval(days => _days) end)
  on conflict (user_id) do update set reason = excluded.reason, banned_by = excluded.banned_by,
    banned_at = excluded.banned_at, expires_at = excluded.expires_at;
  perform public._admin_hub_write('primegram', 'ban', _user, null, jsonb_build_object('reason', left(_why, 500), 'days', _days));
end $$;

create or replace function public.admin_hub_unban(_user uuid)
returns void language plpgsql security definer set search_path = public as $$
declare _lvl text := public._admin_hub_need(false);
begin
  if public.is_staff_user(_user) and _lvl <> 'main' then raise exception 'Only the main admin can unban an admin account'; end if;
  delete from public.user_bans where user_id = _user;
  if not found then raise exception 'This account is not banned'; end if;
  perform public._admin_hub_write('primegram', 'unban', _user, null, '{}'::jsonb);
end $$;

-- Recent Primegram posts or reels for review.
create or replace function public.admin_hub_content(_kind text default 'posts', _q text default '', _limit int default 30, _offset int default 0)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare _lvl text := public._admin_hub_need(false);
  _like text := '%' || replace(replace(replace(btrim(coalesce(_q, ''), ' @'), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  _n int := least(greatest(coalesce(_limit, 30), 1), 100); _o int := greatest(coalesce(_offset, 0), 0);
begin
  if _kind = 'reels' then
    return coalesce((select jsonb_agg(row_to_json(t)::jsonb) from (
      select r.id, r.user_id, r.caption, r.video_url as media_url, r.thumbnail_url, 'video' as media_type, r.created_at,
        r.likes_count, r.views_count, p.username, p.display_name, p.avatar_url, public.is_staff_user(r.user_id) as by_staff
      from public.reels r left join public.profiles p on p.user_id = r.user_id
      where btrim(coalesce(_q, '')) = '' or p.username ilike _like or r.caption ilike _like
      order by r.created_at desc limit _n offset _o) t), '[]'::jsonb);
  end if;
  return coalesce((select jsonb_agg(row_to_json(t)::jsonb) from (
    select x.id, x.user_id, x.caption, x.media_url, x.thumbnail_url, x.media_type, x.created_at,
      x.likes_count, x.views_count, p.username, p.display_name, p.avatar_url, public.is_staff_user(x.user_id) as by_staff
    from public.posts x left join public.profiles p on p.user_id = x.user_id
    where (x.media_type is distinct from 'story') and (btrim(coalesce(_q, '')) = '' or p.username ilike _like or x.caption ilike _like)
    order by x.created_at desc limit _n offset _o) t), '[]'::jsonb);
end $$;

-- Primegram reports with who reported and who is reported.
create or replace function public.admin_hub_reports(_open boolean default true)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare _lvl text := public._admin_hub_need(false);
begin
  return coalesce((select jsonb_agg(row_to_json(t)::jsonb) from (
    select r.id, r.target_type, r.target_id, r.reason, r.details, r.status, r.created_at,
      rp.username as reporter,
      coalesce(po.user_id, re.user_id, case when r.target_type in ('user', 'profile') then r.target_id end) as target_user,
      tp.username as target_username,
      coalesce(po.caption, re.caption) as caption, coalesce(po.thumbnail_url, po.media_url, re.thumbnail_url) as media
    from public.reports r
    left join public.profiles rp on rp.user_id = r.reporter_id
    left join public.posts po on r.target_type = 'post' and po.id = r.target_id
    left join public.reels re on r.target_type = 'reel' and re.id = r.target_id
    left join public.profiles tp on tp.user_id = coalesce(po.user_id, re.user_id, case when r.target_type in ('user', 'profile') then r.target_id end)
    where case when _open then r.status in ('pending', 'open') else true end
    order by r.created_at desc limit 200) t), '[]'::jsonb);
end $$;

create or replace function public.admin_hub_set_report(_id uuid, _status text)
returns void language plpgsql security definer set search_path = public as $$
declare _lvl text := public._admin_hub_need(false);
begin
  if _status not in ('resolved', 'dismissed', 'pending') then raise exception 'Unknown status'; end if;
  update public.reports set status = _status, resolved_by = auth.uid(), updated_at = now() where id = _id;
  if not found then raise exception 'Report not found'; end if;
  perform public._admin_hub_write('primegram', 'report_' || _status, null, _id::text, '{}'::jsonb);
end $$;

-- Open appeals with the action they are about.
create or replace function public.admin_hub_appeals()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare _lvl text := public._admin_hub_need(false);
begin
  return coalesce((select jsonb_agg(row_to_json(t)::jsonb) from (
    select a.id, a.kind, a.message, a.status, a.created_at, a.user_id, p.username, p.display_name,
      m.source_table, m.reason as removed_for, b.reason as ban_reason
    from public.appeals a
    left join public.profiles p on p.user_id = a.user_id
    left join public.moderation_actions m on m.id = a.action_id
    left join public.user_bans b on a.kind = 'ban' and b.user_id = a.user_id
    where a.status = 'open' order by a.created_at limit 100) t), '[]'::jsonb);
end $$;

-- Pending blue-tick requests (full admins).
create or replace function public.admin_hub_verification()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare _lvl text := public._admin_hub_need(true);
begin
  return coalesce((select jsonb_agg(row_to_json(t)::jsonb) from (
    select v.id, v.user_id, v.category, v.full_name, v.links, v.note, v.created_at, (v.document_path is not null) as has_document,
      p.username, p.display_name, p.avatar_url
    from public.verification_requests v left join public.profiles p on p.user_id = v.user_id
    where v.status = 'pending' order by v.created_at limit 100) t), '[]'::jsonb);
end $$;

-- Everything admins did: this app's log plus the existing admin entries in the audit log.
create or replace function public.admin_hub_activity(_limit int default 100)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare _lvl text := public._admin_hub_need(false); _n int := least(greatest(coalesce(_limit, 100), 1), 300);
begin
  return coalesce((select jsonb_agg(row_to_json(t)::jsonb order by t.created_at desc) from (
    select * from (
      select l.created_at, l.app, l.action, l.target_id, a.username as actor, tp.username as target, l.details
      from public.admin_hub_log l left join public.profiles a on a.user_id = l.actor left join public.profiles tp on tp.user_id = l.target_user
      where _lvl <> 'minor' or l.actor = auth.uid()
      union all
      select s.created_at, 'primegram', s.event, null, a.username, tp.username, s.details
      from public.security_audit_log s left join public.profiles a on a.user_id = s.user_id
        left join public.profiles tp on tp.user_id::text = s.details ->> 'target'
      where s.category = 'admin' and s.event not like 'hub\_%' and (_lvl <> 'minor' or s.user_id = auth.uid())
    ) u order by created_at desc limit _n) t), '[]'::jsonb);
end $$;

revoke all on function public._admin_hub_level(uuid), public._admin_hub_need(boolean), public._admin_hub_write(text, text, uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.admin_hub_me(), public.admin_hub_overview(), public.admin_hub_users(text, text, int, int),
  public.admin_hub_ban(uuid, text, int), public.admin_hub_unban(uuid), public.admin_hub_content(text, text, int, int),
  public.admin_hub_reports(boolean), public.admin_hub_set_report(uuid, text), public.admin_hub_appeals(),
  public.admin_hub_verification(), public.admin_hub_activity(int) from public, anon;
grant execute on function public.admin_hub_me(), public.admin_hub_overview(), public.admin_hub_users(text, text, int, int),
  public.admin_hub_ban(uuid, text, int), public.admin_hub_unban(uuid), public.admin_hub_content(text, text, int, int),
  public.admin_hub_reports(boolean), public.admin_hub_set_report(uuid, text), public.admin_hub_appeals(),
  public.admin_hub_verification(), public.admin_hub_activity(int) to authenticated;
