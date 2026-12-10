"use client";

import React, { useEffect } from 'react';
import { Auth } from '@supabase/auth-ui-react';
import { ThemeSupa } from '@supabase/auth-ui-shared';
import { supabase } from '@/integrations/supabase/client';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/components/AuthProvider';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Waves, ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useTheme } from '@/hooks/use-theme';

const Login = () => {
  const { session } = useAuth();
  const navigate = useNavigate();
  const { theme } = useTheme();

  useEffect(() => {
    if (session) {
      navigate('/dashboard');
    }
  }, [session, navigate]);

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-background p-4">
      <div className="mb-8 w-full max-w-md">
        <Button 
          variant="ghost" 
          onClick={() => navigate('/')}
          className="text-muted-foreground hover:text-foreground gap-2"
        >
          <ArrowLeft className="w-4 h-4" /> Back to Home
        </Button>
      </div>

      <Card className="w-full max-w-md shadow-2xl border-border bg-card text-foreground">
        <CardHeader className="text-center space-y-1">
          <div className="flex justify-center mb-4">
            <div className="p-4 bg-indigo-600 rounded-2xl shadow-xl shadow-indigo-600/20">
              <Waves className="w-10 h-10 text-white" />
            </div>
          </div>
          <CardTitle className="text-3xl font-black uppercase tracking-tight">Gig Studio Pro</CardTitle>
          <CardDescription className="text-muted-foreground">
            Sign in or create an account to start managing your repertoire.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Auth
            supabaseClient={supabase}
            providers={['google']}
            appearance={{
              theme: ThemeSupa,
              variables: {
                default: {
                  colors: {
                    brand: '#4f46e5',
                    brandAccent: '#4338ca',
                    inputBackground: 'hsl(var(--background))',
                    inputText: 'hsl(var(--foreground))',
                    inputPlaceholder: 'hsl(var(--muted-foreground))',
                    inputBorder: 'hsl(var(--border))',
                    inputBorderFocus: '#4f46e5',
                    inputBorderHover: 'hsl(var(--ring))',
                  },
                },
              },
              className: {
                container: 'w-full',
                button: 'w-full font-bold uppercase tracking-widest text-[10px] h-11 rounded-xl transition-all',
                input: 'w-full rounded-xl h-11',
                label: 'text-[10px] font-black uppercase tracking-widest text-muted-foreground mb-1.5',
                anchor: 'text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 transition-colors font-bold text-xs',
                message: 'text-xs text-destructive dark:text-destructive-foreground font-medium mt-2',
              }
            }}
            theme={theme}
          />
        </CardContent>
      </Card>

      <p className="mt-6 text-center text-xs text-muted-foreground">
        By continuing you agree to our{' '}
        <a href="/terms" className="font-bold text-indigo-600 hover:text-indigo-500 dark:text-indigo-400">Terms</a>
        {' '}and{' '}
        <a href="/privacy" className="font-bold text-indigo-600 hover:text-indigo-500 dark:text-indigo-400">Privacy Policy</a>.
      </p>

    </div>
  );
};

export default Login;