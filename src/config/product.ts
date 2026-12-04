/**
 * Product-level settings. Everything personal or business-specific comes from
 * environment variables (set them in Vercel → Settings → Environment
 * Variables), so the public product never ships one person's details.
 */
const env = import.meta.env;

export const PRODUCT = {
  name: 'Gig Studio Pro',
  /** Optional "support the developer" link (e.g. Buy Me a Coffee). Hidden when unset. */
  supportUrl: (env.VITE_SUPPORT_URL as string | undefined) || null,
  /** Contact address shown in the privacy policy and terms. */
  contactEmail: (env.VITE_CONTACT_EMAIL as string | undefined) || null,
  /** Legal entity / trading name shown in the privacy policy and terms. */
  businessName: (env.VITE_BUSINESS_NAME as string | undefined) || null,
  /** Set to "true" once the privacy policy and terms have been reviewed. */
  legalPublished: env.VITE_LEGAL_PUBLISHED === 'true',
  /** Comma-separated Supabase user IDs that may use admin/maintenance tools. */
  adminUserIds: String(env.VITE_ADMIN_USER_IDS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
};
