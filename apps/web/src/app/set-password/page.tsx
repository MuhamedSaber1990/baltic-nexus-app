'use client';
import { Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { SignedIn } from '@/components/ui';
import { PasswordForm } from '@/components/password-form';
import { safeNext } from '@/lib/auth';

function SetPassword() {
  const params = useSearchParams();
  const next = safeNext(params.get('next'));
  const router = useRouter();
  return (
    <div style={{ maxWidth: 440, margin: '40px auto' }} className="panel">
      <div className="eyebrow">Account</div>
      <h1 style={{ fontSize: 24, margin: '6px 0 12px' }}>Choose a password</h1>
      <p className="sub">Next time you can sign in with your email and this password, or with a code.</p>
      <PasswordForm onDone={() => router.push(next)} />
    </div>
  );
}

export default function Page() { return <Suspense><SignedIn what="your account"><SetPassword /></SignedIn></Suspense>; }
