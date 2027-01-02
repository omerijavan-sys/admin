# Aurora Admin

One admin app for Primegram X, PIXEL, XORA, Aurora AI, the Prime Store and the rest of AURORA EMPIRE.
Live at https://admin.auroraprime.co.ke/ (served from GitHub Pages through the aurora-empire Vercel project)

## Who can sign in
Only Primegram accounts with the `admin` role (full admins; the main admin is the official Primegram account)
or the `moderator` role (minor admins) in `public.user_roles`. Everyone else is signed out at once.
The check is `admin_hub_me()` on the server, not this page.

| | Main admin | Full admin | Minor admin |
|---|---|---|---|
| People: blue tick, ban and unban (not staff) | yes | yes | yes |
| Ban or unban another admin | yes | no | no |
| Posts and reels: remove (with reason, appealable) | yes | yes | yes, not staff content |
| Reports, appeals | yes | yes | yes |
| Aurora AI checks: remove, keep up, put back, keep removed | yes | yes | yes, not staff content or child-safety items |
| Aurora AI checks settings (on/off, automatic removal, videos a day) | yes | yes | no |
| Deduct Aura, founding creator, blue tick requests | yes | yes | no |
| Add or remove minor admins | yes | no | no |
| XORA, Aurora AI plans and credits, Prime Store reviews | yes | yes | no |
| Aurora Events organisers: approve, turn down, suspend | yes | yes | no |
| Auralis: artist verification, song review, Auralis bans | yes | yes | no |
| PIXEL | by PIXEL team role (owner, admin, moderator) | | |

## Entry code
Before the sign-in page, everyone is asked for an entry code. Only the main admin sets or changes it (Entry code page). The database keeps only a bcrypt hash, checks it in `admin_hub_gate_enter` (5 wrong tries per address or 30 in all per 15 minutes), and gives a 12-hour pass that the page sends as the `x-admin-gate` header. Aurora Admin's `admin_hub_*` functions refuse without a valid pass once a code is set. Until a code is set the screen is skipped.

## How it stays safe on a public site
- The site holds only the Supabase address and the publishable key, which are public by design. No service key, no secrets.
- Every read and action is a database function or row rule that checks the caller's role itself
  (`admin_hub_*` in `supabase/migrations`, plus the apps' own `admin_*`, `ai_admin_*`, `xora_admin_*`, `store_*`, `review_verification`, `decide_appeal`, `remove_content` and PIXEL's `team_*`).
  Hiding a button is never the only guard.
- Actions are logged in `admin_hub_log` and `security_audit_log` (PIXEL in `pixel.moderation_actions`).
- The session is kept for the browser tab only.
- Google sign-in returns through Aurora Empire's sign-in page (`/ai/signin/?return=admin`), which hands the session to this one fixed address.

## Aurora AI checks
Every new post, reel, story and comment on Primegram X, XORA and PIXEL is queued in `ai_mod_items` and checked by the
`aurora-moderate` edge function (AURORA-EMPIRE `backend/functions/aurora-moderate`): OpenAI's free moderation model for words and
photos, Gemini Flash for videos. Clear breaks come down at once (a copy is kept so the owner can appeal and an admin can put it back),
unsure ones stay up and wait on the "Aurora AI checks" page, and if the AI can't answer the item waits there too. Possible child abuse
always comes down, is never shown here, and only full admins can act on it. Three removals an admin confirms within 90 days suspend
the account for 7 days. Database side: `supabase/migrations/20261225120000_aurora_ai_moderation.sql`.

## PlaySafe
Download links for the Google Play copies of the apps (AAB and APK), served from each app repo's newest GitHub release. Add an app to `PLAY_APPS` in `app.js` once its Play build exists.

## Files
- `index.html`, `app.js`, `styles.css`: the whole app, no build step.
- `vendor/supabase.js`: supabase-js 2.121.0 (MIT, see `vendor/supabase-LICENSE`).
- `supabase/migrations/`: the database changes this app added (already applied to the live project).

## Aurora Events organisers
Only organisers approved here (and Primegram admins) can create or publish events on Aurora Events. Blue-tick and official
accounts are approved the moment they apply. Suspending an organiser takes their unsold upcoming events off sale; tickets
already sold stay valid. Database side: `ev_organizers` and `ev_admin_*` in the aurora-events repo
(`supabase/aurora-events-organizers.sql`).
