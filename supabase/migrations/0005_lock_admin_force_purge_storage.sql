-- Launch blocker: admin_force_purge_storage is SECURITY DEFINER and deletes
-- every file older than N days from ANY bucket. Postgres grants EXECUTE on new
-- functions to PUBLIC by default, so any signed-in user (and possibly the
-- anon key) could call it through the REST RPC endpoint and wipe storage.
--
-- After this migration only the service role can run it (Supabase SQL editor,
-- or an edge function using the service-role key).
--
-- To run it yourself from the Supabase dashboard SQL editor:
--   SELECT public.admin_force_purge_storage('public_audio', 45);

REVOKE EXECUTE ON FUNCTION public.admin_force_purge_storage(TEXT, INTEGER) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.admin_force_purge_storage(TEXT, INTEGER) FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_force_purge_storage(TEXT, INTEGER) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.admin_force_purge_storage(TEXT, INTEGER) TO service_role;
