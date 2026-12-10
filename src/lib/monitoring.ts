/**
 * Error monitoring. Does nothing unless VITE_SENTRY_DSN is set, and the
 * Sentry SDK is only downloaded when it is, so the app stays light otherwise.
 * Only error details and the signed-in user's id are sent: no emails,
 * song content or session replays.
 */
type SentryModule = typeof import('@sentry/react');

const DSN = import.meta.env.VITE_SENTRY_DSN as string | undefined;
let sentry: Promise<SentryModule | null> | null = null;

export const initMonitoring = (): void => {
  if (!DSN || sentry) return;
  sentry = import('@sentry/react')
    .then((Sentry) => {
      Sentry.init({
        dsn: DSN,
        environment: import.meta.env.MODE,
        release: import.meta.env.VITE_APP_VERSION as string | undefined,
        // Sentry v11 replaced `sendDefaultPii` with `dataCollection`:
        // collect no user info, cookies, headers or bodies automatically.
        // The only user data ever sent is the id set via setMonitoringUser.
        dataCollection: {
          userInfo: false,
          cookies: false,
          httpHeaders: false,
          httpBodies: [],
          urlQueryParams: false,
        },
        tracesSampleRate: 0,
      });
      return Sentry;
    })
    .catch(() => null);
};

export const reportError = (error: unknown, context?: Record<string, unknown>): void => {
  if (!sentry) return;
  void sentry.then((Sentry) => Sentry?.captureException(error, context ? { extra: context } : undefined));
};

export const setMonitoringUser = (userId: string | null): void => {
  if (!sentry) return;
  void sentry.then((Sentry) => Sentry?.setUser(userId ? { id: userId } : null));
};
