import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { PrismaService } from '../prisma.service.js';
import { hashToken, newToken } from '../common/tokens.js';
import { apiOrigin, config } from '../config.js';
import { HostInvites } from '../visits/hosts.controller.js';

export type Provider = 'google' | 'microsoft';

/** Tenant ID Microsoft uses for personal accounts (Outlook.com, Hotmail, Xbox). */
const MSA_TENANT = '9188040d-6c67-4c5b-b112-36a304b66dad';

/**
 * Whether a Microsoft sign-in proves the user owns the email address. Work and school tenants can set any
 * email on their users, so the address is trusted only for personal accounts (verified by Microsoft) or
 * when Microsoft states the tenant owns the email's domain (the optional xms_edov claim, which must be
 * enabled under Token configuration in the app registration).
 * The ID token comes straight from the token endpoint over TLS, so its claims are read without
 * re-checking the signature (OpenID Connect Core 3.1.3.7).
 */
export function microsoftEmailVerified(idToken: string | undefined): boolean {
  if (!idToken) return false;
  try {
    const claims = JSON.parse(Buffer.from(idToken.split('.')[1] ?? '', 'base64url').toString('utf8')) as { tid?: string; xms_edov?: boolean | string };
    return claims.tid === MSA_TENANT || claims.xms_edov === true || claims.xms_edov === 'true' || claims.xms_edov === '1';
  } catch {
    return false;
  }
}

interface ProviderInfo { authUrl: string; tokenUrl: string; userinfoUrl: string; clientId: string; clientSecret: string; scope: string }

function info(p: Provider): ProviderInfo {
  const c = config();
  if (p === 'google') return {
    authUrl: 'https://accounts.google.com/o/oauth2/v2/auth', tokenUrl: 'https://oauth2.googleapis.com/token',
    userinfoUrl: 'https://openidconnect.googleapis.com/v1/userinfo', clientId: c.GOOGLE_CLIENT_ID, clientSecret: c.GOOGLE_CLIENT_SECRET,
    scope: 'openid email profile',
  };
  const t = c.MICROSOFT_TENANT;
  return {
    authUrl: `https://login.microsoftonline.com/${t}/oauth2/v2.0/authorize`, tokenUrl: `https://login.microsoftonline.com/${t}/oauth2/v2.0/token`,
    userinfoUrl: 'https://graph.microsoft.com/oidc/userinfo', clientId: c.MICROSOFT_CLIENT_ID, clientSecret: c.MICROSOFT_CLIENT_SECRET,
    scope: 'openid email profile',
  };
}

export function providerEnabled(p: Provider) { const i = info(p); return !!(i.clientId && i.clientSecret); }

/** Authorization-code flow with PKCE and a one-time hashed state. */
@Injectable()
export class OAuthService {
  constructor(private readonly prisma: PrismaService, private readonly hostInvites: HostInvites) {}

  redirectUri(p: Provider) { return `${apiOrigin()}/api/auth/${p}/callback`; }

  async start(p: Provider, returnTo?: string): Promise<string> {
    if (!providerEnabled(p)) throw new NotFoundException(`${p} sign-in is not configured`);
    const i = info(p);
    const state = newToken(24);
    const verifier = newToken(48);
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    await this.prisma.oAuthState.create({ data: {
      stateHash: hashToken(state), provider: p === 'google' ? 'GOOGLE' : 'MICROSOFT', codeVerifier: verifier,
      returnTo: returnTo?.startsWith('/') && !returnTo.startsWith('//') ? returnTo : '/', expiresAt: new Date(Date.now() + 10 * 60_000),
    } });
    const q = new URLSearchParams({ client_id: i.clientId, redirect_uri: this.redirectUri(p), response_type: 'code', scope: i.scope,
      state, code_challenge: challenge, code_challenge_method: 'S256', prompt: 'select_account' });
    return `${i.authUrl}?${q}`;
  }

  async finish(p: Provider, code: string, state: string) {
    const st = await this.prisma.oAuthState.findUnique({ where: { stateHash: hashToken(state) } });
    if (!st || st.expiresAt < new Date()) throw new BadRequestException('Sign-in link expired. Please try again.');
    await this.prisma.oAuthState.delete({ where: { id: st.id } });
    const i = info(p);
    const tokenRes = await fetch(i.tokenUrl, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: i.clientId, client_secret: i.clientSecret, code, code_verifier: st.codeVerifier,
        grant_type: 'authorization_code', redirect_uri: this.redirectUri(p) }) });
    if (!tokenRes.ok) throw new BadRequestException('Sign-in failed at the token step');
    const tok = (await tokenRes.json()) as { access_token: string; id_token?: string };
    const uiRes = await fetch(i.userinfoUrl, { headers: { authorization: `Bearer ${tok.access_token}` } });
    if (!uiRes.ok) throw new BadRequestException('Sign-in failed reading the profile');
    const ui = (await uiRes.json()) as { sub: string; email?: string; email_verified?: boolean; name?: string };
    if (!ui.sub || !ui.email) throw new BadRequestException('The account has no email address');
    // Google always states email_verified. For Microsoft, see microsoftEmailVerified. An unverified email
    // can still sign in, but never grants admin rights or coordinator invitations.
    const verified = p === 'google' ? ui.email_verified === true : microsoftEmailVerified(tok.id_token);
    const authProvider = p === 'google' ? 'GOOGLE' as const : 'MICROSOFT' as const;
    // Keyed by provider + subject; never merged with another provider's account on email alone.
    const user = await this.prisma.user.upsert({
      where: { authProvider_providerSubject: { authProvider, providerSubject: ui.sub } },
      create: { authProvider, providerSubject: ui.sub, email: ui.email, displayName: ui.name ?? ui.email, emailVerifiedAt: verified ? new Date() : null },
      update: { email: ui.email, ...(verified ? { emailVerifiedAt: new Date() } : {}) },
    });
    // Coordinator invitations for this verified email become memberships now.
    if (verified) await this.hostInvites.attach(user.id, ui.email);
    // Bootstrap admins from configuration: only for verified emails, and only ever upgrades.
    if (verified && user.platformRole !== 'ADMIN' && config().ADMIN_EMAILS.includes(ui.email.toLowerCase())) {
      return { user: await this.prisma.user.update({ where: { id: user.id }, data: { platformRole: 'ADMIN' } }), returnTo: st.returnTo ?? '/' };
    }
    return { user, returnTo: st.returnTo ?? '/' };
  }
}
