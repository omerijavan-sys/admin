-- Aurora AI moderation for Primegram X, XORA and PIXEL.
-- New posts, reels, stories, comments and XORA posts are queued here the moment they are saved, and the
-- aurora-moderate edge function checks them (OpenAI's free moderation model for text and photos, Gemini Flash
-- for video). Clear breaks of the rules come down at once and are kept so they can be appealed and put back;
-- unsure ones stay up and wait in Aurora Admin's "Aurora AI checks" queue. If the AI can't answer, the item goes
-- to that queue instead of being removed (fail open). Account suspensions only follow 3 confirmed strikes.

-- ---------- tables ----------
create table if not exists public.ai_mod_settings (
  id int primary key default 1 check (id = 1),
  enabled boolean not null default true,          -- check new content at all
  auto_remove boolean not null default true,      -- take down clear breaks without waiting for an admin
  video_daily_limit int not null default 300,     -- videos sent to Gemini per day (cost cap); more go to thumbnail only
  strike_limit int not null default 3,            -- confirmed strikes in 90 days before a 7-day suspension
  updated_at timestamptz not null default now(),
  updated_by uuid
);
insert into public.ai_mod_settings (id) values (1) on conflict do nothing;

create table if not exists public.ai_mod_items (
  id uuid primary key default gen_random_uuid(),
  app text not null check (app in ('primegram', 'xora', 'pixel')),
  src text not null check (src in ('public.posts', 'public.reels', 'public.post_comments', 'public.reel_comments',
    'public.xora_posts', 'public.xora_stories', 'pixel.posts', 'pixel.reels', 'pixel.stories', 'pixel.comments', 'pixel.reel_comments')),
  kind text not null,
  content_id uuid not null,
  user_id uuid,
  status text not null default 'queued' check (status in ('queued', 'checking', 'clear', 'review', 'removed', 'kept', 'confirmed', 'restored', 'skipped')),
  attempts int not null default 0,
  excerpt text,
  media jsonb not null default '[]'::jsonb,
  verdict text,
  categories text[] not null default '{}',
  scores jsonb,
  model text,
  reason text,
  urgent boolean not null default false,
  action_id uuid,                 -- public.moderation_actions row (Primegram X and XORA removals)
  snapshot jsonb,                 -- the removed PIXEL row, so it can be put back
  appeal text,                    -- PIXEL appeal message (Primegram X and XORA use public.appeals)
  appealed_at timestamptz,
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  review_note text,
  cost_usd numeric(10, 6) not null default 0,
  error text,
  created_at timestamptz not null default now(),
  checked_at timestamptz,
  unique (src, content_id)
);
create index if not exists ai_mod_items_status_idx on public.ai_mod_items (status, created_at);
create index if not exists ai_mod_items_user_idx on public.ai_mod_items (user_id, status);
alter table public.ai_mod_items enable row level security;
alter table public.ai_mod_settings enable row level security;
revoke all on public.ai_mod_items, public.ai_mod_settings from anon, authenticated;

-- Primegram's removal log can now hold comments and XORA posts too (appeals and decide_appeal work for them).
alter table public.moderation_actions drop constraint if exists moderation_actions_source_table_check;
alter table public.moderation_actions add constraint moderation_actions_source_table_check
  check (source_table = any (array['posts', 'reels', 'post_comments', 'reel_comments', 'xora_posts', 'xora_stories']));
-- XORA can show "Aurora AI removed your post".
alter table public.xora_notifications drop constraint if exists xora_notifications_type_check;
alter table public.xora_notifications add constraint xora_notifications_type_check
  check (type = any (array['like', 'follow', 'follow_request', 'comment', 'repost', 'quote', 'mention', 'moderation']));

-- ---------- queueing ----------
create or replace function public._ai_mod_kick() returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform net.http_post(
    url := 'https://nrtvvddlnreqskzqksss.supabase.co/functions/v1/aurora-moderate',
    headers := jsonb_build_object('Content-Type', 'application/json'),
    body := '{"kick":true}'::jsonb, timeout_milliseconds := 150000);
exception when others then null; -- the minute sweep picks it up
end $$;

create or replace function public._ai_mod_enqueue() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  _src text := tg_table_schema || '.' || tg_table_name;
  r jsonb := to_jsonb(new);
  _app text; _kind text;
begin
  if current_setting('aurora.mod_skip', true) = '1' then return null; end if;
  if not coalesce((select s.enabled from public.ai_mod_settings s where s.id = 1), false) then return null; end if;
  _app := case when tg_table_schema = 'pixel' then 'pixel' when tg_table_name like 'xora_%' then 'xora' else 'primegram' end;
  _kind := case _src
    when 'public.posts' then case when r->>'media_type' = 'story' then 'story' else 'post' end
    when 'public.reels' then 'reel'
    when 'public.xora_posts' then case when r->>'reply_to_id' is not null then 'reply' else 'post' end
    when 'public.xora_stories' then 'story'
    when 'pixel.posts' then 'post' when 'pixel.reels' then 'reel' when 'pixel.stories' then 'story'
    else 'comment' end;
  -- A video post's automatic reel copy is checked through the post; a bare XORA repost has nothing new in it.
  if _src = 'public.reels' and r->>'source_post_id' is not null then return null; end if;
  if _src = 'public.xora_posts' and r->>'repost_of_id' is not null then return null; end if;
  insert into public.ai_mod_items (app, src, kind, content_id, user_id)
    values (_app, _src, _kind, (r->>'id')::uuid, nullif(r->>'user_id', '')::uuid)
  on conflict (src, content_id) do update set status = 'queued', attempts = 0, error = null, created_at = now()
    where public.ai_mod_items.status in ('clear', 'kept', 'review', 'skipped');
  perform public._ai_mod_kick();
  return null;
end $$;

do $$
declare t text; s text;
begin
  foreach t in array array['public.posts', 'public.reels', 'public.post_comments', 'public.reel_comments', 'public.xora_posts',
    'public.xora_stories', 'pixel.posts', 'pixel.reels', 'pixel.stories', 'pixel.comments', 'pixel.reel_comments'] loop
    execute format('drop trigger if exists ai_mod_enqueue on %s', t);
    execute format('create trigger ai_mod_enqueue after insert on %s for each row execute function public._ai_mod_enqueue()', t);
  end loop;
  -- Edited words or swapped media are checked again.
  foreach t in array array['public.posts', 'public.reels', 'pixel.posts', 'pixel.reels'] loop
    execute format('drop trigger if exists ai_mod_recheck on %s', t);
  end loop;
  create trigger ai_mod_recheck after update of caption, media_url, media_items on public.posts for each row
    when (old.caption is distinct from new.caption or old.media_url is distinct from new.media_url or old.media_items::text is distinct from new.media_items::text)
    execute function public._ai_mod_enqueue();
  create trigger ai_mod_recheck after update of caption, video_url on public.reels for each row
    when (old.caption is distinct from new.caption or old.video_url is distinct from new.video_url)
    execute function public._ai_mod_enqueue();
  create trigger ai_mod_recheck after update of caption, image_url, video_url, photos on pixel.posts for each row
    when (old.caption is distinct from new.caption or old.image_url is distinct from new.image_url or old.video_url is distinct from new.video_url or old.photos is distinct from new.photos)
    execute function public._ai_mod_enqueue();
  create trigger ai_mod_recheck after update of caption, video_url on pixel.reels for each row
    when (old.caption is distinct from new.caption or old.video_url is distinct from new.video_url)
    execute function public._ai_mod_enqueue();
  foreach t in array array['public.post_comments', 'pixel.comments', 'pixel.reel_comments'] loop
    s := case t when 'public.post_comments' then 'content' else 'text' end;
    execute format('drop trigger if exists ai_mod_recheck on %s', t);
    execute format('create trigger ai_mod_recheck after update of %I on %s for each row when (old.%I is distinct from new.%I) execute function public._ai_mod_enqueue()', s, t, s, s);
  end loop;
end $$;

-- ---------- worker side (service role only) ----------
create or replace function public._ai_mod_service() returns void
language plpgsql stable set search_path = '' as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' and current_user not in ('postgres', 'supabase_admin') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
end $$;

-- Hand the worker up to _n items, with the live row of each.
create or replace function public.ai_mod_claim(_n int default 4)
returns table (id uuid, app text, src text, kind text, content_id uuid, user_id uuid, attempts int, row_data jsonb, videos_today int, video_limit int)
language plpgsql security definer set search_path = '' as $$
declare it public.ai_mod_items; r jsonb; _vt int; _vl int;
begin
  perform public._ai_mod_service();
  select count(*) into _vt from public.ai_mod_items i where i.checked_at >= date_trunc('day', now()) and i.model like '%gemini%';
  select s.video_daily_limit into _vl from public.ai_mod_settings s where s.id = 1;
  for it in
    update public.ai_mod_items q set status = 'checking', attempts = q.attempts + 1
    where q.id in (select i.id from public.ai_mod_items i where i.status = 'queued' order by i.created_at limit greatest(1, least(_n, 10)) for update skip locked)
    returning q.*
  loop
    execute format('select to_jsonb(t) from %s t where t.id = $1', it.src) into r using it.content_id;
    if r is null then
      update public.ai_mod_items set status = 'skipped', checked_at = now(), reason = 'Deleted before the check' where ai_mod_items.id = it.id;
      continue;
    end if;
    id := it.id; app := it.app; src := it.src; kind := it.kind; content_id := it.content_id; user_id := it.user_id;
    attempts := it.attempts; row_data := r; videos_today := _vt; video_limit := coalesce(_vl, 300);
    return next;
  end loop;
end $$;

-- Put stuck checks back in the queue; after 3 tries the item waits for a person (fail open).
create or replace function public.ai_mod_sweep() returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  perform public._ai_mod_service();
  update public.ai_mod_items set status = 'review', verdict = 'review', reason = coalesce(reason, 'Aurora AI couldn''t finish checking this'), checked_at = now()
    where status = 'checking' and attempts >= 3 and created_at < now() - interval '5 minutes';
  update public.ai_mod_items set status = 'queued' where status = 'checking' and attempts < 3 and created_at < now() - interval '5 minutes';
  select count(*) into n from public.ai_mod_items where status = 'queued';
  return n;
end $$;

create or replace function public._ai_mod_label(_kind text, _app text) returns text
language sql immutable set search_path = '' as $$
  select case _kind when 'reel' then 'reel' when 'story' then 'story' when 'comment' then 'comment'
    when 'reply' then 'reply' else 'post' end || case when _app = 'xora' then ' on XORA' when _app = 'pixel' then ' on PIXEL' else '' end
$$;

-- Take the content down: keep a copy for appeals, delete the live row, tell the owner.
create or replace function public._ai_mod_takedown(_id uuid, _actor uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare it public.ai_mod_items; snap jsonb; aid uuid; _t text; _why text; _label text;
begin
  select * into it from public.ai_mod_items where id = _id for update;
  if not found then return false; end if;
  execute format('select to_jsonb(t) from %s t where t.id = $1', it.src) into snap using it.content_id;
  if snap is null then
    update public.ai_mod_items set status = 'skipped', reason = coalesce(reason, 'Already deleted') where id = _id;
    return false;
  end if;
  _t := split_part(it.src, '.', 2);
  _why := left(coalesce(nullif(it.reason, ''), 'it breaks the community rules'), 240);
  _label := public._ai_mod_label(it.kind, it.app);
  if it.app in ('primegram', 'xora') then
    insert into public.moderation_actions (user_id, source_table, reason, snapshot, removed_by)
      values (it.user_id, _t, left((case when _actor is null then 'Aurora AI: ' else '' end) || _why, 300), snap, _actor)
      returning id into aid;
    if it.src = 'public.posts' then
      delete from public.reels where source_post_id = it.content_id; -- the automatic reel copy of a video post
    end if;
    execute format('delete from %s where id = $1', it.src) using it.content_id;
    perform public._notify_moderation(it.user_id, null, aid,
      (case when _actor is null then 'Aurora AI removed your ' else 'Your ' end) || _label || (case when _actor is null then '' else ' was removed' end)
      || ': ' || _why || '. You can appeal.');
    if it.app = 'xora' and it.user_id is not null then
      begin
        insert into public.xora_notifications (user_id, actor_id, type) values (it.user_id, it.user_id, 'moderation');
      exception when others then null; end;
    end if;
    update public.ai_mod_items set status = 'removed', action_id = aid, snapshot = null where id = _id;
  else
    insert into pixel.moderation_actions (admin_id, target_user_id, action, content_type, content_id, snapshot, note)
      values (_actor, it.user_id, case when _actor is null then 'ai_remove' else 'remove' end,
        case it.src when 'pixel.reel_comments' then 'reel_comment' else it.kind end, it.content_id, it.excerpt,
        (case when _actor is null then 'Aurora AI: ' else '' end) || _why);
    execute format('delete from %s where id = $1', it.src) using it.content_id;
    begin
      insert into pixel.notifications (user_id, type, title, body) values (it.user_id, 'moderation',
        case when _actor is null then 'Aurora AI removed your ' else 'We removed your ' end || public._ai_mod_label(it.kind, 'primegram'),
        'Why: ' || _why || '. If this is a mistake, open Settings, then Removed content, to ask for a review.');
    exception when others then null; end;
    update public.ai_mod_items set status = 'removed', snapshot = snap where id = _id;
  end if;
  return true;
end $$;

-- Put removed content back from the kept copy.
create or replace function public._ai_mod_restore(_id uuid, _note text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare it public.ai_mod_items; act public.moderation_actions; _t text;
begin
  select * into it from public.ai_mod_items where id = _id for update;
  if not found or it.status not in ('removed', 'confirmed') then return false; end if;
  perform set_config('aurora.mod_skip', '1', true);
  perform set_config('primegram.ai_check', '1', true);
  _t := split_part(it.src, '.', 2);
  if it.action_id is not null then
    select * into act from public.moderation_actions where id = it.action_id for update;
    if found and not act.restored then
      execute format('insert into public.%I select (jsonb_populate_record(null::public.%I, $1)).*', act.source_table, act.source_table) using act.snapshot;
      update public.moderation_actions set restored = true where id = act.id;
    end if;
    update public.appeals set status = 'reversed', reply = left(coalesce(nullif(btrim(_note), ''), 'Put back after a review.'), 500), decided_by = auth.uid(), decided_at = now()
      where action_id = it.action_id and status = 'open';
    perform public._notify_moderation(it.user_id, null, gen_random_uuid(), 'Your ' || public._ai_mod_label(it.kind, it.app) || ' is back. We checked it again and it''s fine.');
  elsif it.snapshot is not null then
    execute format('insert into pixel.%I select (jsonb_populate_record(null::pixel.%I, $1)).*', _t, _t) using it.snapshot;
    begin
      insert into pixel.notifications (user_id, type, title, body) values (it.user_id, 'moderation',
        'Your ' || public._ai_mod_label(it.kind, 'primegram') || ' is back', 'We checked it again and it''s fine.');
    exception when others then null; end;
  end if;
  perform set_config('aurora.mod_skip', '', true);
  perform set_config('primegram.ai_check', '', true);
  update public.ai_mod_items set status = 'restored', snapshot = null, reviewed_by = auth.uid(), reviewed_at = now(), review_note = nullif(btrim(_note), '') where id = _id;
  return true;
end $$;

-- 3 confirmed strikes in 90 days: a 7-day suspension (never staff). Primegram X and XORA share one account.
create or replace function public._ai_mod_strikes(_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare it public.ai_mod_items; n int; lim int;
begin
  select * into it from public.ai_mod_items where id = _id;
  if not found or it.user_id is null then return; end if;
  select s.strike_limit into lim from public.ai_mod_settings s where s.id = 1;
  select count(*) into n from public.ai_mod_items i where i.user_id = it.user_id and i.status = 'confirmed'
    and (case when it.app = 'pixel' then i.app = 'pixel' else i.app <> 'pixel' end)
    and coalesce(i.reviewed_at, i.created_at) > now() - interval '90 days';
  if n < coalesce(lim, 3) then return; end if;
  if it.app = 'pixel' then
    if pixel.is_admin(it.user_id) or pixel.is_suspended(it.user_id) then return; end if;
    insert into pixel.account_suspensions (user_id, reason, suspended_until, created_by)
      values (it.user_id, 'other', now() + interval '7 days', auth.uid())
      on conflict (user_id) do update set reason = excluded.reason, suspended_until = excluded.suspended_until, created_by = excluded.created_by, created_at = now();
    insert into pixel.moderation_actions (admin_id, target_user_id, action, note) values (auth.uid(), it.user_id, 'suspend', n || ' confirmed strikes from Aurora AI, 7 days');
  else
    if public.is_staff_user(it.user_id) or public.is_main_admin(it.user_id)
       or exists (select 1 from public.user_bans b where b.user_id = it.user_id and (b.expires_at is null or b.expires_at > now())) then return; end if;
    insert into public.user_bans (user_id, reason, banned_by, banned_at, expires_at)
      values (it.user_id, n || ' posts removed for breaking the rules in 90 days', auth.uid(), now(), now() + interval '7 days')
      on conflict (user_id) do update set reason = excluded.reason, banned_by = excluded.banned_by, banned_at = excluded.banned_at, expires_at = excluded.expires_at;
  end if;
  begin
    perform public._admin_hub_write(it.app, 'ai_strike_suspend', it.user_id, null, jsonb_build_object('strikes', n, 'days', 7));
  exception when others then null; end;
end $$;

-- The worker's answer for one item.
create or replace function public.ai_mod_apply(_id uuid, _verdict text, _categories text[], _scores jsonb, _reason text,
  _model text, _urgent boolean, _cost numeric, _excerpt text, _media jsonb, _error text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare it public.ai_mod_items; st public.ai_mod_settings; _v text := _verdict; staff boolean;
begin
  perform public._ai_mod_service();
  select * into it from public.ai_mod_items where id = _id for update;
  if not found or it.status <> 'checking' then return 'gone'; end if;
  select * into st from public.ai_mod_settings where id = 1;
  update public.ai_mod_items set excerpt = left(coalesce(_excerpt, excerpt), 600), media = coalesce(_media, media),
    cost_usd = cost_usd + coalesce(_cost, 0), model = coalesce(_model, model), error = left(_error, 500)
    where id = _id;
  if _v = 'error' then
    if it.attempts >= 3 then
      update public.ai_mod_items set status = 'review', verdict = 'review', reason = 'Aurora AI couldn''t finish checking this', checked_at = now() where id = _id;
      return 'review';
    end if;
    update public.ai_mod_items set status = 'queued' where id = _id;
    return 'retry';
  end if;
  if _v not in ('clear', 'review', 'remove') then raise exception 'Unknown verdict'; end if;
  update public.ai_mod_items set verdict = _v, categories = coalesce(_categories, '{}'), scores = _scores,
    reason = left(_reason, 300), urgent = coalesce(_urgent, false), checked_at = now() where id = _id;
  if _v = 'remove' then
    staff := case when it.app = 'pixel' then pixel.is_admin(it.user_id) else public.is_staff_user(it.user_id) end;
    -- Admins' own content and a switched-off auto removal go to a person instead. Urgent child-safety hits always come down.
    if (not st.auto_remove or staff) and not coalesce(_urgent, false) then _v := 'review'; end if;
  end if;
  if _v = 'remove' then
    if public._ai_mod_takedown(_id, null) then return 'removed'; end if;
    return 'skipped';
  end if;
  update public.ai_mod_items set status = case when _v = 'clear' then 'clear' else 'review' end where id = _id;
  return _v;
end $$;

revoke all on function public.ai_mod_claim(int), public.ai_mod_apply(uuid, text, text[], jsonb, text, text, boolean, numeric, text, jsonb, text),
  public.ai_mod_sweep(), public._ai_mod_takedown(uuid, uuid), public._ai_mod_restore(uuid, text), public._ai_mod_strikes(uuid),
  public._ai_mod_kick(), public._ai_mod_service() from public, anon, authenticated;
grant execute on function public.ai_mod_claim(int), public.ai_mod_apply(uuid, text, text[], jsonb, text, text, boolean, numeric, text, jsonb, text),
  public.ai_mod_sweep() to service_role;

-- Primegram's own appeal flow (decide_appeal) keeps the queue in step: reversed = restored, upheld = confirmed strike.
create or replace function public._ai_mod_follow_appeal() returns trigger
language plpgsql security definer set search_path = '' as $$
declare _item uuid;
begin
  if new.action_id is null or new.status = old.status then return new; end if;
  select id into _item from public.ai_mod_items where action_id = new.action_id;
  if _item is null then return new; end if;
  if new.status = 'reversed' then
    update public.ai_mod_items set status = 'restored', reviewed_by = new.decided_by, reviewed_at = now(), review_note = new.reply where id = _item and status in ('removed', 'confirmed');
  elsif new.status = 'upheld' then
    update public.ai_mod_items set status = 'confirmed', reviewed_by = new.decided_by, reviewed_at = now(), review_note = new.reply where id = _item and status = 'removed';
    perform public._ai_mod_strikes(_item);
  end if;
  return new;
end $$;
drop trigger if exists ai_mod_follow_appeal on public.appeals;
create trigger ai_mod_follow_appeal after update of status on public.appeals for each row execute function public._ai_mod_follow_appeal();

-- ---------- people whose content was removed ----------
create or replace function public.ai_mod_my_removals() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'app', i.app, 'kind', i.kind, 'reason', i.reason, 'excerpt', left(i.excerpt, 200),
    'status', i.status, 'created_at', i.created_at, 'appealed', i.appealed_at is not null or exists (select 1 from public.appeals a where a.action_id = i.action_id),
    'can_appeal', i.status = 'removed' and i.created_at > now() - interval '30 days' and i.appealed_at is null
      and not exists (select 1 from public.appeals a where a.action_id = i.action_id))
    order by i.created_at desc), '[]'::jsonb)
  from public.ai_mod_items i
  where i.user_id = auth.uid() and i.status in ('removed', 'confirmed', 'restored') and i.created_at > now() - interval '180 days'
$$;

create or replace function public.ai_mod_appeal(_id uuid, _message text) returns void
language plpgsql security definer set search_path = '' as $$
declare it public.ai_mod_items; msg text := btrim(coalesce(_message, ''));
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  if char_length(msg) < 10 or char_length(msg) > 1000 then raise exception 'Tell us what happened in 10 to 1000 characters' using errcode = '22023'; end if;
  select * into it from public.ai_mod_items where id = _id and user_id = auth.uid() for update;
  if not found then raise exception 'That isn''t yours to appeal' using errcode = '42501'; end if;
  if it.status <> 'removed' then raise exception 'This can''t be appealed now' using errcode = '22023'; end if;
  if it.created_at < now() - interval '30 days' then raise exception 'Appeals close 30 days after a removal' using errcode = '22023'; end if;
  if it.appealed_at is not null or exists (select 1 from public.appeals a where a.action_id = it.action_id) then
    raise exception 'You already appealed this' using errcode = '23505';
  end if;
  if it.action_id is not null then
    insert into public.appeals (user_id, kind, action_id, message) values (auth.uid(), 'removal', it.action_id, msg);
  end if;
  update public.ai_mod_items set appeal = msg, appealed_at = now() where id = _id;
end $$;
revoke all on function public.ai_mod_my_removals(), public.ai_mod_appeal(uuid, text) from public, anon;
grant execute on function public.ai_mod_my_removals(), public.ai_mod_appeal(uuid, text) to authenticated;

-- ---------- Aurora Admin ----------
create or replace function public.admin_hub_ai_queue(_view text default 'review', _app text default null, _limit int default 50, _offset int default 0)
returns jsonb language plpgsql stable security definer set search_path = 'public' as $$
declare _lvl text := public._admin_hub_need(false);
begin
  return coalesce((select jsonb_agg(row_to_json(t)::jsonb) from (
    select i.id, i.app, i.kind, i.status, i.verdict, i.categories, i.reason, i.urgent, i.created_at, i.checked_at, i.model,
      left(i.excerpt, 600) as excerpt,
      case when i.urgent then '[]'::jsonb else i.media end as media,   -- possible child abuse is never shown
      (select jsonb_object_agg(k, round((v::text)::numeric, 2)) from jsonb_each(coalesce(i.scores, '{}'::jsonb)) e(k, v)
        where jsonb_typeof(v) = 'number' and (v::text)::numeric >= 0.2) as scores,
      i.user_id, p.username, p.display_name, p.avatar_url,
      coalesce(i.appeal, ap.message) as appeal, coalesce(i.appealed_at, ap.created_at) as appealed_at, ap.id as appeal_id,
      i.review_note, i.reviewed_at,
      (select count(*) from public.ai_mod_items s where s.user_id = i.user_id and s.status = 'confirmed'
        and (case when i.app = 'pixel' then s.app = 'pixel' else s.app <> 'pixel' end) and coalesce(s.reviewed_at, s.created_at) > now() - interval '90 days') as strikes
    from public.ai_mod_items i
    left join public.profiles p on p.user_id = i.user_id
    left join public.appeals ap on ap.action_id = i.action_id and ap.status = 'open'
    where (_app is null or i.app = _app)
      and case coalesce(_view, 'review')
        when 'review' then i.status = 'review'
        when 'removed' then i.status = 'removed'
        when 'appeals' then i.status = 'removed' and (i.appealed_at is not null or ap.id is not null)
        when 'urgent' then i.urgent and i.status in ('removed', 'review')
        when 'done' then i.status in ('confirmed', 'kept', 'restored')
        else i.status not in ('queued', 'checking', 'skipped') end
    order by i.urgent desc, i.created_at desc
    limit least(greatest(coalesce(_limit, 50), 1), 100) offset greatest(coalesce(_offset, 0), 0)) t), '[]'::jsonb);
end $$;

create or replace function public.admin_hub_ai_decide(_id uuid, _action text, _note text default null)
returns text language plpgsql security definer set search_path = 'public' as $$
declare _lvl text := public._admin_hub_need(false); it public.ai_mod_items; _n text := nullif(btrim(coalesce(_note, '')), '');
begin
  select * into it from public.ai_mod_items where id = _id for update;
  if not found then raise exception 'Not found'; end if;
  if it.urgent and _lvl = 'minor' then raise exception 'Only full admins can handle child-safety items' using errcode = '42501'; end if;
  if it.app <> 'pixel' and it.user_id is not null and public.is_staff_user(it.user_id) and _lvl = 'minor' then
    raise exception 'Staff can''t act on another admin''s content' using errcode = '42501';
  end if;
  if _action = 'keep' then
    if it.status <> 'review' then raise exception 'Only items waiting for a review can be kept'; end if;
    update public.ai_mod_items set status = 'kept', reviewed_by = auth.uid(), reviewed_at = now(), review_note = _n where id = _id;
  elsif _action = 'remove' then
    if it.status <> 'review' then raise exception 'Only items waiting for a review can be removed here'; end if;
    if _n is not null then update public.ai_mod_items set reason = left(_n, 240) where id = _id; end if;
    if not public._ai_mod_takedown(_id, auth.uid()) then raise exception 'It was already deleted'; end if;
    update public.ai_mod_items set status = 'confirmed', reviewed_by = auth.uid(), reviewed_at = now(), review_note = _n where id = _id;
    perform public._ai_mod_strikes(_id);
  elsif _action = 'confirm' then
    if it.status <> 'removed' then raise exception 'Only removed items can be confirmed'; end if;
    update public.ai_mod_items set status = 'confirmed', reviewed_by = auth.uid(), reviewed_at = now(), review_note = _n where id = _id;
    update public.appeals set status = 'upheld', reply = left(coalesce(_n, 'We reviewed it and the removal stands.'), 500), decided_by = auth.uid(), decided_at = now()
      where action_id = it.action_id and status = 'open';
    if it.app = 'pixel' and it.appealed_at is not null then
      begin
        insert into pixel.notifications (user_id, type, title, body) values (it.user_id, 'moderation', 'Your review is done', 'We checked again and the removal stands.' || coalesce(' ' || _n, ''));
      exception when others then null; end;
    end if;
    perform public._ai_mod_strikes(_id);
  elsif _action = 'restore' then
    if not public._ai_mod_restore(_id, _n) then raise exception 'Only removed items can be put back'; end if;
  else
    raise exception 'Unknown action';
  end if;
  perform public._admin_hub_write(it.app, 'ai_' || _action, it.user_id, it.content_id::text, jsonb_build_object('kind', it.kind, 'note', _n, 'reason', it.reason));
  return (select status from public.ai_mod_items where id = _id);
end $$;

create or replace function public.admin_hub_ai_stats() returns jsonb
language plpgsql stable security definer set search_path = 'public' as $$
declare _lvl text := public._admin_hub_need(false);
begin
  return (select jsonb_build_object(
    'settings', (select to_jsonb(s) - 'id' from public.ai_mod_settings s where s.id = 1),
    'waiting', (select count(*) from public.ai_mod_items where status = 'review'),
    'urgent', (select count(*) from public.ai_mod_items where urgent and status in ('removed', 'review')),
    'appeals', (select count(*) from public.ai_mod_items i where i.status = 'removed' and (i.appealed_at is not null
      or exists (select 1 from public.appeals a where a.action_id = i.action_id and a.status = 'open'))),
    'queued', (select count(*) from public.ai_mod_items where status in ('queued', 'checking')),
    'checked_24h', (select count(*) from public.ai_mod_items where checked_at > now() - interval '24 hours'),
    'removed_24h', (select count(*) from public.ai_mod_items where checked_at > now() - interval '24 hours' and verdict = 'remove'),
    'review_24h', (select count(*) from public.ai_mod_items where checked_at > now() - interval '24 hours' and verdict = 'review'),
    'videos_today', (select count(*) from public.ai_mod_items where checked_at >= date_trunc('day', now()) and model like '%gemini%'),
    'cost_today_usd', (select coalesce(sum(cost_usd), 0) from public.ai_mod_items where checked_at >= date_trunc('day', now())),
    'cost_30d_usd', (select coalesce(sum(cost_usd), 0) from public.ai_mod_items where checked_at > now() - interval '30 days')));
end $$;

create or replace function public.admin_hub_ai_settings(_enabled boolean, _auto_remove boolean, _video_daily_limit int default null)
returns void language plpgsql security definer set search_path = 'public' as $$
declare _lvl text := public._admin_hub_need(true);
begin
  if _video_daily_limit is not null and (_video_daily_limit < 0 or _video_daily_limit > 5000) then raise exception 'Choose 0 to 5000 videos a day'; end if;
  update public.ai_mod_settings set enabled = coalesce(_enabled, enabled), auto_remove = coalesce(_auto_remove, auto_remove),
    video_daily_limit = coalesce(_video_daily_limit, video_daily_limit), updated_at = now(), updated_by = auth.uid() where id = 1;
  perform public._admin_hub_write('aurora_ai', 'ai_moderation_settings', null, null,
    jsonb_build_object('enabled', _enabled, 'auto_remove', _auto_remove, 'video_daily_limit', _video_daily_limit));
end $$;
revoke all on function public.admin_hub_ai_queue(text, text, int, int), public.admin_hub_ai_decide(uuid, text, text),
  public.admin_hub_ai_stats(), public.admin_hub_ai_settings(boolean, boolean, int) from public, anon;
grant execute on function public.admin_hub_ai_queue(text, text, int, int), public.admin_hub_ai_decide(uuid, text, text),
  public.admin_hub_ai_stats(), public.admin_hub_ai_settings(boolean, boolean, int) to authenticated;

-- ---------- the minute sweep ----------
create or replace function public.ai_mod_cron() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if public.ai_mod_sweep() > 0 then perform public._ai_mod_kick(); end if;
end $$;
revoke all on function public.ai_mod_cron() from public, anon, authenticated;
select cron.unschedule(jobid) from cron.job where jobname = 'aurora-moderate-sweep';
select cron.schedule('aurora-moderate-sweep', '* * * * *', 'select public.ai_mod_cron()');
