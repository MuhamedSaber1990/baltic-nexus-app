/** Where to go after signing in: finish onboarding or set a password first, then the page the user wanted. */
export function nextStep(r: { needsOnboarding?: boolean; needsPassword?: boolean }, returnTo: string) {
  if (r.needsOnboarding) return `/onboarding?next=${encodeURIComponent(returnTo)}`;
  if (r.needsPassword) return `/set-password?next=${encodeURIComponent(returnTo)}`;
  return returnTo;
}

/** Only same-site paths are accepted as a destination after sign-in. */
export function safeNext(value: string | null, fallback = '/dashboard') {
  return value && value.startsWith('/') && !value.startsWith('//') ? value : fallback;
}
