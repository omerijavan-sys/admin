-- XORA's live build (before the 'moderation' notification type) crashes its
-- Notifications page on an unknown type. Hold XORA in-app notices behind a switch
-- until the XORA build with the moderation row is in production, then run:
--   update public.ai_mod_settings set xora_notice = true;
-- People still get the Primegram notice and see removals in Appeals meanwhile.
alter table public.ai_mod_settings add column if not exists xora_notice boolean not null default false;

do $mig$
declare d text;
begin
  select pg_get_functiondef('public._ai_mod_takedown'::regproc) into d;
  if position('xora_notice' in d) = 0 then
    d := replace(d,
      $a$if it.app = 'xora' and it.user_id is not null then$a$,
      $a$if it.app = 'xora' and it.user_id is not null and coalesce((select s.xora_notice from public.ai_mod_settings s limit 1), false) then$a$);
    if position('xora_notice' in d) = 0 then raise exception 'pattern not found'; end if;
    execute d;
  end if;
end
$mig$;
