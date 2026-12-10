"use client";

import { useEffect, useState } from 'react';
import { useAuth } from '@/components/auth-context';
import { supabase } from '@/integrations/supabase/client';
import { PRODUCT } from '@/config/product';

/**
 * True for the app's administrators: a user ID listed in VITE_ADMIN_USER_IDS,
 * or anyone the database's is_admin() function recognises.
 *
 * This only hides tools in the UI. The real protection is server-side (the
 * edge functions check ADMIN_USER_IDS; dangerous SQL functions are revoked).
 */
export function useIsAdmin(): { isAdmin: boolean; checked: boolean } {
  const { user } = useAuth();
  const [state, setState] = useState({ isAdmin: false, checked: false });

  useEffect(() => {
    let cancelled = false;
    if (!user) {
      setState({ isAdmin: false, checked: true });
      return;
    }
    if (PRODUCT.adminUserIds.includes(user.id)) {
      setState({ isAdmin: true, checked: true });
      return;
    }
    supabase.rpc('is_admin')
      .then(({ data, error }) => {
        if (!cancelled) setState({ isAdmin: !error && data === true, checked: true });
      }, () => {
        if (!cancelled) setState({ isAdmin: false, checked: true });
      });
    return () => { cancelled = true; };
  }, [user]);

  return state;
}
