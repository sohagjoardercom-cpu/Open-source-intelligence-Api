import React, { useState } from 'react';
import { Lock, Shield, X } from 'lucide-react';
import { Button, Input } from './ui/primitives';
import { apiRequest, hasSessionToken, setSessionToken } from '../lib/api';
import type { IntegrationStatus } from '../types/seo';

interface SecurityAccessModalProps {
  open: boolean;
  status: IntegrationStatus | null;
  onClose: () => void;
  onAuthUpdated: () => Promise<void>;
}

export function SecurityAccessModal({
  open,
  status,
  onClose,
  onAuthUpdated,
}: SecurityAccessModalProps) {
  const [passcode, setPasscode] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; isError: boolean } | null>(null);

  if (!open) return null;

  const isSignedIn = hasSessionToken();
  const mode = status?.authMode ?? 'open-preview';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (passcode.trim().length < 4) {
      setFeedback({ text: 'Enter a valid passcode (8+ chars when claiming).', isError: true });
      return;
    }

    setBusy(true);
    try {
      const endpoint = mode === 'open-preview' ? '/api/auth/claim' : '/api/auth/login';
      const res = await apiRequest<{ token: string }>(endpoint, {
        method: 'POST',
        body: { passcode },
      });
      setSessionToken(res.token);
      setPasscode('');
      setFeedback({
        text:
          mode === 'open-preview'
            ? 'Workspace passcode enabled and session authenticated.'
            : 'Signed in with Bearer session token (stored in memory only).',
        isError: false,
      });
      await onAuthUpdated();
    } catch (err) {
      setFeedback({
        text: err instanceof Error ? err.message : 'Authentication failed.',
        isError: true,
      });
    } finally {
      setBusy(false);
    }
  };

  const handleSignOut = () => {
    setSessionToken(null);
    setFeedback({ text: 'Signed out. In-memory Bearer token cleared.', isError: false });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="security-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
    >
      <div className="w-full max-w-md rounded-lg border border-slate-200 bg-white shadow-lg">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-blue-700" aria-hidden="true" />
            <h2 id="security-modal-title" className="text-base font-semibold text-slate-900">
              Workspace Access & Security
            </h2>
          </div>
          <Button variant="ghost" size="icon" aria-label="Close security modal" onClick={onClose}>
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="space-y-4 p-5 text-sm">
          <div className="rounded-md border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700 space-y-1">
            <p className="font-semibold text-slate-900">Server Security Posture</p>
            <p>
              Auth mode:{' '}
              <span className="font-mono font-medium text-slate-900">
                {mode === 'env-passcode'
                  ? 'ADMIN_PASSCODE enforced'
                  : mode === 'claimed-passcode'
                    ? 'Claimed passcode enforced'
                    : 'Open local preview'}
              </span>
            </p>
            <p>
              All API credentials (Gemini, PageSpeed, Search Console, GitHub) live strictly on the
              server and are never sent to the browser. Rate limiting is active on all API routes.
            </p>
          </div>

          {isSignedIn ? (
            <div className="flex items-center justify-between rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs text-emerald-900">
              <span>Authenticated session active (in-memory Bearer token).</span>
              <Button variant="outline" size="sm" onClick={handleSignOut}>
                Sign Out
              </Button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-3">
              <div>
                <label htmlFor="workspace-passcode" className="mb-1 block text-xs font-medium text-slate-700">
                  {mode === 'open-preview'
                    ? 'Claim Workspace Passcode (min 8 chars)'
                    : 'Enter Workspace Passcode'}
                </label>
                <Input
                  id="workspace-passcode"
                  type="password"
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  placeholder="••••••••"
                />
              </div>
              <Button type="submit" disabled={busy} className="w-full">
                <Lock className="h-4 w-4" />
                {mode === 'open-preview' ? 'Enable Passcode Protection' : 'Sign In'}
              </Button>
            </form>
          )}

          {feedback ? (
            <p
              role="status"
              className={`text-xs font-medium ${
                feedback.isError ? 'text-red-700' : 'text-emerald-700'
              }`}
            >
              {feedback.text}
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
