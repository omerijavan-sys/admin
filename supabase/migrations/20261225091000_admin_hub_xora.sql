-- XORA moderation through the admin app, logged like everything else. Full admins only (XORA's own rule).
-- Deleting the post also removes its reports (xora_reports.post_id cascades).
create or replace function public.admin_hub_xora_report(_id uuid, _status text, _delete_post boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare _lvl text := public._admin_hub_need(true); _post uuid; _owner uuid;
begin
  if _status not in ('actioned', 'dismissed') then raise exception 'Unknown status'; end if;
  select post_id into _post from public.xora_reports where id = _id;
  if not found then raise exception 'Report not found'; end if;
  if _delete_post then
    select user_id into _owner from public.xora_posts where id = _post;
    if not found then raise exception 'The post is already gone'; end if;
    if public.is_staff_user(_owner) and _lvl <> 'main' then raise exception 'Only the main admin can delete an admin''s post'; end if;
    delete from public.xora_posts where id = _post;
    perform public._admin_hub_write('xora', 'post_deleted', _owner, _post::text, jsonb_build_object('report', _id));
  else
    update public.xora_reports set status = _status where id = _id;
    perform public._admin_hub_write('xora', 'report_' || _status, null, _id::text, '{}'::jsonb);
  end if;
end $$;
revoke all on function public.admin_hub_xora_report(uuid, text, boolean) from public, anon;
grant execute on function public.admin_hub_xora_report(uuid, text, boolean) to authenticated;
