-- PIXEL's notices about Aurora AI removals: point to Privacy & security, then Removed content (where the review button is),
-- and keep each notice in a fixed wording so PIXEL can show it in Swahili (pixel-push/notices-sw.ts).
do $$
declare d text;
begin
  d := pg_get_functiondef('public._ai_mod_takedown(uuid, uuid)'::regprocedure);
  d := replace(d, 'open Settings, then Removed content, to ask for a review.', 'open Settings, then Privacy & security, then Removed content, to ask for a review.');
  execute d;
  d := pg_get_functiondef('public.admin_hub_ai_decide(uuid, text, text)'::regprocedure);
  d := replace(d, '''We checked again and the removal stands.'' || coalesce('' '' || _n, '''')', '''We checked again and the removal stands.''');
  execute d;
end $$;
