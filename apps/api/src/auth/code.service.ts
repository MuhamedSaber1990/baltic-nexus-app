import { BadRequestException, Injectable } from '@nestjs/common';
import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { PrismaService } from '../prisma.service.js';
import { MailService } from '../mail/mail.service.js';
import { config } from '../config.js';
import { tr } from '../common/i18n.js';

export type CodePurpose = 'SIGN_IN' | 'RESET';

const CODE_MINUTES = 10;
const MAX_ATTEMPTS = 5;
const PER_MINUTE = 1;
const PER_HOUR = 5;

export const normalizeEmail = (email: string) => email.trim().toLowerCase();

/** One-time sign-in codes sent by email. Only an HMAC of each code is stored, and each code allows five tries. */
@Injectable()
export class CodeService {
  constructor(private readonly prisma: PrismaService, private readonly mail: MailService) {}

  private hash(email: string, purpose: CodePurpose, code: string) {
    return createHmac('sha256', config().SESSION_SECRET).update(`${email}:${purpose}:${code}`).digest('hex');
  }

  /**
   * Sends a code unless this address asked too recently. Callers always answer the same way, so the
   * response never reveals whether an account exists.
   */
  async request(rawEmail: string, purpose: CodePurpose) {
    const email = normalizeEmail(rawEmail);
    const now = Date.now();
    const [lastMinute, lastHour] = await Promise.all([
      this.prisma.otpCode.count({ where: { email, createdAt: { gt: new Date(now - 60_000) } } }),
      this.prisma.otpCode.count({ where: { email, createdAt: { gt: new Date(now - 3_600_000) } } }),
    ]);
    if (lastMinute >= PER_MINUTE || lastHour >= PER_HOUR) return;
    const user = await this.prisma.user.findUnique({ where: { email }, select: { id: true, locale: true } });
    if (purpose === 'RESET' && !user) return;

    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    const row = await this.prisma.otpCode.create({ data: { email, purpose, codeHash: this.hash(email, purpose, code), expiresAt: new Date(now + CODE_MINUTES * 60_000) } });
    const reset = purpose === 'RESET';
    const en = `Your code to ${reset ? 'reset your Baltic Nexus password' : 'sign in to Baltic Nexus'} is:\n\n${code}\n\nIt works once and expires in ${CODE_MINUTES} minutes. If you didn't ask for it, ignore this email; nobody can sign in without the code.\n`;
    const lt = `Jūsų kodas ${reset ? 'Baltic Nexus slaptažodžiui atkurti' : 'prisijungti prie Baltic Nexus'}:\n\n${code}\n\nKodas tinka vieną kartą ir galioja ${CODE_MINUTES} min. Jei jo neprašėte, nekreipkite dėmesio į šį laišką; be kodo niekas negali prisijungti.\n`;
    // Existing accounts get their own language; a new address gets both, English first.
    await this.mail.send({
      key: `code:${row.id}`, type: 'auth.code', to: email, priority: 'high',
      subject: user ? tr(user.locale, { en: `${code} is your Baltic Nexus code`, lt: `${code} – jūsų Baltic Nexus kodas` }) : `${code} is your Baltic Nexus code / jūsų Baltic Nexus kodas`,
      text: user ? tr(user.locale, { en, lt }) : `${en}\n---\n\n${lt}`,
    });
  }

  /** Accepts the latest unused code for this address. Wrong guesses count against it; five ends it. */
  async verify(rawEmail: string, code: string, purpose: CodePurpose) {
    const email = normalizeEmail(rawEmail);
    const invalid = new BadRequestException('That code is wrong or has expired. Ask for a new one.');
    const row = await this.prisma.otpCode.findFirst({ where: { email, purpose, consumedAt: null, expiresAt: { gt: new Date() } }, orderBy: { createdAt: 'desc' } });
    if (!row || row.attempts >= MAX_ATTEMPTS) throw invalid;
    const given = Buffer.from(this.hash(email, purpose, code.trim()), 'hex');
    const expected = Buffer.from(row.codeHash, 'hex');
    if (!timingSafeEqual(given, expected)) {
      await this.prisma.otpCode.update({ where: { id: row.id }, data: { attempts: { increment: 1 } } });
      throw invalid;
    }
    // One use: this code and any older unused ones for the address stop working.
    await this.prisma.otpCode.updateMany({ where: { email, consumedAt: null }, data: { consumedAt: new Date() } });
    return email;
  }
}
