"use client";

import React from 'react';
import { Link } from 'react-router-dom';
import { PRODUCT } from '@/config/product';
import { ProductFooter } from '@/components/SupportBanner';

/**
 * Privacy policy and terms of use.
 *
 * DRAFT: written to match what the app actually does today, but not legal
 * advice. Have it reviewed for your country before setting
 * VITE_LEGAL_PUBLISHED=true. Business name and contact email come from
 * VITE_BUSINESS_NAME and VITE_CONTACT_EMAIL.
 */

const LAST_UPDATED = '4 December 2026';

const who = () => PRODUCT.businessName || '[Business name]';
const contact = () => PRODUCT.contactEmail || '[contact email]';

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section className="space-y-3">
    <h2 className="text-lg font-bold text-foreground">{title}</h2>
    <div className="space-y-3 text-[15px] leading-relaxed text-muted-foreground">{children}</div>
  </section>
);

const Shell: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <div className="min-h-screen bg-background">
    <div className="mx-auto max-w-2xl px-6 py-12">
      <Link to="/" className="text-sm font-semibold text-indigo-500 hover:underline">← {PRODUCT.name}</Link>
      {!PRODUCT.legalPublished && (
        <div className="mt-6 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-700 dark:text-amber-300">
          Draft — not yet in effect. This page is awaiting review.
        </div>
      )}
      <h1 className="mt-6 text-3xl font-black tracking-tight text-foreground">{title}</h1>
      <p className="mt-2 text-sm text-muted-foreground">Last updated {LAST_UPDATED}</p>
      <div className="mt-10 space-y-10">{children}</div>
    </div>
    <ProductFooter />
  </div>
);

export const PrivacyPage: React.FC = () => (
  <Shell title="Privacy policy">
    <Section title="Who we are">
      <p>{PRODUCT.name} is run by {who()}. Questions about your data: <a className="text-indigo-500 underline" href={`mailto:${contact()}`}>{contact()}</a>.</p>
    </Section>
    <Section title="What we collect">
      <ul className="list-disc space-y-2 pl-5">
        <li><strong>Account details:</strong> your email address and sign-in information.</li>
        <li><strong>Your music library:</strong> songs, keys, notes, ratings, setlists, and the charts, lead sheets, lyrics and audio you upload or link.</li>
        <li><strong>Profile and sharing settings:</strong> your display name and anything you choose to make public.</li>
        <li><strong>Technical data:</strong> basic logs and error reports needed to keep the service running.</li>
      </ul>
      <p>We don't sell your data and we don't use it for advertising.</p>
    </Section>
    <Section title="How we use it">
      <p>To run the app: store and sync your library across devices, show your charts, build setlists, share the pages you choose to share, and fix problems.</p>
    </Section>
    <Section title="Services that process your data">
      <ul className="list-disc space-y-2 pl-5">
        <li><strong>Supabase</strong>: account sign-in, database and file storage.</li>
        <li><strong>Vercel</strong>: hosts the web app.</li>
        <li><strong>Cloudflare R2</strong>: stores audio and chart files.</li>
        <li><strong>Render</strong>: processes reference audio you ask the app to fetch.</li>
        <li><strong>Google Gemini</strong>: AI features (setlist ordering, suggestions, song details) receive song titles, artists and related setlist details when you use them.</li>
        <li><strong>YouTube Data API and Apple iTunes Search</strong>: receive song titles and artists when you search for reference media or metadata.</li>
        <li><strong>AllOrigins</strong> (public web proxy): receives the address of a chord page when you import chords from a link.</li>
        <li><strong>Sentry</strong> (if enabled): receives error reports with your account ID, never your email or song content.</li>
      </ul>
      <p>These providers may process data outside your country.</p>
    </Section>
    <Section title="What's public">
      <p>Your library is private by default. If you turn on a public repertoire page or share a gig page, the songs and details on that page can be seen by anyone with the link.</p>
    </Section>
    <Section title="Keeping and deleting your data">
      <p>We keep your data while your account is open. To export or delete your account and data, email <a className="text-indigo-500 underline" href={`mailto:${contact()}`}>{contact()}</a> and we'll do it within 30 days.</p>
    </Section>
    <Section title="Your rights">
      <p>You can ask to see, correct, export or delete your personal information, and complain to your local privacy regulator.</p>
    </Section>
    <Section title="Changes">
      <p>If we change this policy in a meaningful way, we'll tell you in the app or by email before it takes effect.</p>
    </Section>
  </Shell>
);

export const TermsPage: React.FC = () => (
  <Shell title="Terms of use">
    <Section title="The service">
      <p>{PRODUCT.name}, run by {who()}, helps musicians manage repertoire, setlists and charts and read them on stage. By creating an account you agree to these terms.</p>
    </Section>
    <Section title="Your account">
      <p>Keep your sign-in details safe; you're responsible for activity on your account. You must be old enough to agree to these terms where you live.</p>
    </Section>
    <Section title="Your content">
      <p>You own what you add. You give us permission to store, process and display it only so we can run the service for you, including on pages you choose to share.</p>
      <p>Only upload sheet music, lyrics and audio you have the right to use. Reference audio features are for your personal practice. We'll remove content when we receive a valid copyright complaint.</p>
    </Section>
    <Section title="Fair use">
      <p>Don't misuse the service: no attempts to access other people's data, overload the system, or use it for anything unlawful.</p>
    </Section>
    <Section title="Availability">
      <p>We work to keep the app reliable, but it's provided as is. Keep your own copies of important charts. Features may change.</p>
    </Section>
    <Section title="Liability">
      <p>To the extent the law allows, we're not liable for indirect losses, such as a missed gig or lost income, arising from use of the service. Nothing here limits rights you have under consumer law that can't be excluded.</p>
    </Section>
    <Section title="Ending your account">
      <p>You can stop using the service and ask us to delete your account at any time. We may suspend accounts that break these terms.</p>
    </Section>
    <Section title="Contact">
      <p><a className="text-indigo-500 underline" href={`mailto:${contact()}`}>{contact()}</a></p>
    </Section>
  </Shell>
);
