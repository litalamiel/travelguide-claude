# Accounts: how to switch them on

Accounts were switched on on Dec 26, 2026, with Google login and the European project. The Google app is published, so anyone with a Google account can log in. Do not add a logo to it without planning for a Google review. Without the public key below, the site keeps saving in the browser only.

1. **Supabase project in Europe.** Project Settings > General shows the region. If it isn't in Europe, make a new project there: a region can't be changed later.
2. **Database.** SQL Editor > New query > paste `supabase/accounts.sql` > Run. It can be run again safely. Then run `supabase/learning.sql` if this is a new project.
3. **Google login.** In Google Cloud make an OAuth client (Web application) with the redirect address `https://<project>.supabase.co/auth/v1/callback`. Put its id and secret in Supabase > Authentication > Sign In / Providers > Google.
4. **Meta login.** On developers.facebook.com make an app with Facebook Login, the same redirect address, and the permissions `public_profile` and `email`. Put its id and secret in Supabase > Providers > Facebook.
5. **Where login returns.** Supabase > Authentication > URL Configuration: Site URL `https://mytravelmaps.app`, and `https://mytravelmaps.app/**` and `https://travelguide-claude.vercel.app/**` (the old address, still open) under Redirect URLs. Under Sign In / Providers, turn Email off.
6. **Vercel.** Add `VITE_SUPABASE_PUBLISHABLE_KEY` with the key that starts with `sb_publishable_`. Change `SUPABASE_URL` and `SUPABASE_SECRET_KEY` to the same project. Redeploy. Do this last: it makes Log in appear.

The European project `travel-maps-europe` already has the database part (Dec 26, 2026). No map is ever removed automatically: a deleted map is marked and kept until the account is deleted.

Before opening to everyone: Supabase Pro (daily backups, no pausing).

## Working without logging in

Use a second Supabase project for testing. In a local `.env`:

```
VITE_SUPABASE_URL=https://<test project>.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
VITE_DEV_LOGIN_EMAIL=test@example.com
VITE_DEV_LOGIN_PASSWORD=...
```

`npm run dev` then signs in by itself. That code is left out of the live build.

## Where things are

- `supabase/accounts.sql`: the tables and every rule about who may see or change what. `supabase/tests/run.sh` tests them on a local Postgres.
- `src/cloud.ts`: login, files, publishing. `src/sync.ts`: keeps the browser and the account the same.
- `api/public.js`: the public store and map pages. `api/account.js`: deleting an account. `api/_lib/limit.js`: daily limits on paid features.
- Selling, buying and payouts: [PAYMENTS.md](PAYMENTS.md).
- `vercel.json`: caching and the browser's security rules. A new outside script needs to be added there.

When the terms change, change `TERMS_VERSION` in `src/cloud.ts` and `current_terms()` in the SQL together, and run that function in Supabase.

## The screens

- `src/session.ts`: who is signed in and which account window is open.
- `src/Account.tsx`: login window, "Bringing your maps", account menu, Account page. `src/account.css` styles them.
- `src/Legal.tsx`: Terms (`#terms`) and Privacy (`#privacy`). Fill in `BUSINESS` before switching login on. When the text changes in a way that matters, change `TERMS_VERSION` in `src/cloud.ts` and `current_terms()` in the database together, and everyone is asked again.
- None of it shows until `VITE_SUPABASE_PUBLISHABLE_KEY` is set. The window offers only the logins that are switched on in Supabase.
