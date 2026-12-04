/**
 * Admin-only guard for edge functions that act on every user's data
 * (storage purges, bulk migrations, GitHub sync, storage setup).
 *
 * Set the ADMIN_USER_IDS secret to a comma-separated list of Supabase user
 * IDs:  supabase secrets set ADMIN_USER_IDS=<your-user-id>
 *
 * Fails closed: if the secret is missing, nobody can run these functions.
 */
export const isAdminUser = (userId: string): boolean => {
  // @ts-ignore: Deno global
  const raw: string = Deno.env.get('ADMIN_USER_IDS') ?? '';
  return raw.split(',').map((s) => s.trim()).filter(Boolean).includes(userId);
};

export const adminOnlyResponse = (corsHeaders: Record<string, string>) =>
  new Response(JSON.stringify({ error: 'Admin only' }), {
    status: 403,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
