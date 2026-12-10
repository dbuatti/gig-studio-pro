"use client";

import React, { useEffect, Suspense } from "react";
import { useAuth } from '@/components/auth-context';
import { Routes, Route, Navigate } from "react-router-dom";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import ErrorBoundary from "@/components/ErrorBoundary";
import { PlaybackProvider } from "@/components/PlaybackProvider";

// Lazy: GlobalPlayer pulls in framer-motion and renders nothing until a song
// is active, so deferring it keeps the animation library off the landing
// and public pages.
const GlobalPlayer = React.lazy(() => import("@/components/GlobalPlayer"));
import { useIsAdmin } from "@/hooks/use-is-admin";

const Login = React.lazy(() => import("@/pages/Login"));
const Landing = React.lazy(() => import("@/pages/Landing"));
const NotFound = React.lazy(() => import("@/pages/NotFound"));
const GigEntry = React.lazy(() => import("@/pages/GigEntry"));
const PublicGigView = React.lazy(() => import("@/pages/PublicGigView"));
const PublicRepertoire = React.lazy(() => import("@/pages/PublicRepertoire"));
const Index = React.lazy(() => import("@/pages/Index"));
const Profile = React.lazy(() => import("@/pages/Profile"));
const SheetReaderMode = React.lazy(() => import("@/pages/SheetReaderMode"));
const AuditReaderMode = React.lazy(() => import("@/pages/AuditReaderMode"));
const SongStudio = React.lazy(() => import("@/pages/SongStudio"));
const DebugPage = React.lazy(() => import("@/pages/DebugPage"));
const EmergencyCleanup = React.lazy(() => import("@/pages/EmergencyCleanup"));
const PrivacyPage = React.lazy(() => import("@/pages/Legal").then(m => ({ default: m.PrivacyPage })));
const TermsPage = React.lazy(() => import("@/pages/Legal").then(m => ({ default: m.TermsPage })));

const RENDER_WORKER_URL = "https://yt-audio-api-1-wedr.onrender.com";

const KeepAliveWorker = () => {
  const { session } = useAuth();

  useEffect(() => {
    if (!session) return;

    const pingWorker = async () => {
      try {
        await fetch(RENDER_WORKER_URL, { mode: 'no-cors' });
      } catch (e) {
        // Silent fail on heartbeat
      }
    };

    pingWorker();
    const interval = setInterval(pingWorker, 10 * 60 * 1000);
    
    return () => clearInterval(interval);
  }, [session]);

  return null;
};

const RootRoute = () => {
  const { session, loading } = useAuth();
  if (loading) return <LoadingSpinner />;
  if (!session) return <Landing />;
  // "Reader is home": open straight into the reader on launch. Leaving the
  // reader for the studio sets a flag so the dashboard isn't bounced back.
  if (localStorage.getItem('reader_is_home') === '1' && sessionStorage.getItem('reader_left_for_studio') !== '1') {
    return <Navigate to="/sheet-reader" replace />;
  }
  return <Index />;
};

const ProtectedRoute = ({ children }: { children: React.ReactNode }) => {
  const { session, loading } = useAuth();
  if (loading) return <LoadingSpinner />;
  if (!session) return <Navigate to="/login" />;
  return <>{children}</>;
};

/** Maintenance pages: administrators only; everyone else gets a 404. */
const AdminRoute = ({ children }: { children: React.ReactNode }) => {
  const { session, loading } = useAuth();
  const { isAdmin, checked } = useIsAdmin();
  if (loading || (session && !checked)) return <LoadingSpinner />;
  if (!session) return <Navigate to="/login" />;
  if (!isAdmin) return <NotFound />;
  return <>{children}</>;
};

const MainLayout = () => {
  return (
    <PlaybackProvider>
      <ErrorBoundary>
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-[100] focus:rounded-lg focus:bg-studio-surface focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-studio-foreground focus:shadow-lg"
      >
        Skip to main content
      </a>
      <Suspense fallback={<LoadingSpinner />}>
        <KeepAliveWorker />
        <main id="main-content" className="min-h-screen">
        <Routes>
          <Route path="/" element={<RootRoute />} />
          <Route path="/login" element={<Login />} />
          <Route path="/privacy" element={<PrivacyPage />} />
          <Route path="/terms" element={<TermsPage />} />
          <Route path="/repertoire/:slug" element={<PublicRepertoire />} />
          <Route path="/gig" element={<GigEntry />} />
          <Route path="/gig/:code" element={<PublicGigView />} />
          <Route path="/setlist/:id" element={<PublicGigView />} />
          <Route path="/dashboard" element={<Navigate to="/" replace />} />
          
          {/* Protected Routes */}
          <Route path="/emergency-cleanup" element={<AdminRoute><EmergencyCleanup /></AdminRoute>} />
          <Route path="/profile" element={<ProtectedRoute><Profile /></ProtectedRoute>} />
          <Route path="/sheet-reader/:songId?" element={<ProtectedRoute><SheetReaderMode /></ProtectedRoute>} />
          <Route path="/audit-reader/:songId?" element={<ProtectedRoute><AuditReaderMode /></ProtectedRoute>} />
          <Route path="/gig/:gigId/song/:songId" element={<ProtectedRoute><SongStudio /></ProtectedRoute>} />
          <Route path="/debug" element={<AdminRoute><DebugPage /></AdminRoute>} />
          <Route path="*" element={<NotFound />} />
        </Routes>
        </main>
      </Suspense>
      </ErrorBoundary>
      <Suspense fallback={null}>
        <GlobalPlayer />
      </Suspense>
    </PlaybackProvider>
  );
};

export default MainLayout;