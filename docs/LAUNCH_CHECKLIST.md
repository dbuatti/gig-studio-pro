# Launch checklist (opening sign-ups to other musicians)

## 1. Security steps that need you (code is ready, not yet live)

1. **Set the admin secret for edge functions.** Find your user ID in Supabase → Authentication → Users.
   ```bash
   supabase secrets set ADMIN_USER_IDS=<your-user-id>
   ```
2. **Deploy the locked-down functions.** These are `emergency-purge`, `migrate-to-r2`, `rename-r2-assets`, `re-extract-legacy`, `create-storage-bucket`, `setup-storage-policies` and `github-file-sync`. CI does not deploy them.
   ```bash
   supabase functions deploy
   ```
   Until this is done, any signed-in user can call them.
3. **Apply migration `0005_lock_admin_force_purge_storage.sql`**, with `supabase db push` or by pasting it into the SQL editor. After this, the in-app "Emergency Cleanup → DB purge" button stops working by design. Run `SELECT public.admin_force_purge_storage('public_audio', 45);` in the SQL editor instead.
4. **Set these in Vercel → Project → Settings → Environment Variables (Production):**
   - `VITE_ADMIN_USER_IDS`: your user ID. It shows the admin menu and the /debug and /emergency-cleanup pages to you only.
   - `VITE_SUPPORT_URL`: your Buy Me a Coffee link. Leave it empty to hide it.
   - `VITE_BUSINESS_NAME` and `VITE_CONTACT_EMAIL`: used in the footer and the legal pages.
   - `VITE_SENTRY_DSN`: optional error monitoring. Create a free project at sentry.io.
   - `VITE_LEGAL_PUBLISHED=true`: only once the privacy policy and terms are reviewed.

## 2. Before inviting strangers
- [ ] Get `/privacy` and `/terms` reviewed for your country (e.g. the Australian Privacy Act or GDPR).
- [ ] Turn on email confirmation in Supabase Auth, and decide whether sign-up is open or invite-only.
- [ ] Review the `gig_sessions` and `follows` policies flagged in `docs/RLS_AUDIT_2026-11-27.md`.
- [ ] Check the Render worker plan can handle more than one user's audio jobs.
- [ ] Decide on Gemini quota and cost limits, since AI features run on your API key.
- [ ] Make a first-run onboarding: an empty library, plus "add your first song / import a PDF".
- [ ] Add an account deletion path. For now it's by email, as the privacy policy says.

## 3. Later
- Billing (Stripe), product analytics, a landing page with screenshots, and app store wrappers.
