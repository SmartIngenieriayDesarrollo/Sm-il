import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from 'crypto';
import { cookies } from 'next/headers';
import type { MailSession } from './types';

export const SESSION_COOKIE = 'smartpos_mail_session';
const SESSION_TTL_SECONDS = 60 * 60 * 12;

export function getMailDefaults() {
  return {
    host: process.env.MAIL_HOST || 'mail.smartpos.com.co',
    imapPort: Number(process.env.MAIL_IMAP_PORT || 993),
    smtpPort: Number(process.env.MAIL_SMTP_PORT || 465),
  };
}

function getEncryptionKey() {
  const secret = process.env.MAIL_SESSION_SECRET;

  if (!secret && process.env.NODE_ENV === 'production') {
    throw new Error('MAIL_SESSION_SECRET is required in production.');
  }

  const fallback = 'smartpos-mail-dev-secret-change-before-production';
  return createHash('sha256').update(secret || fallback).digest();
}

function base64Url(buffer: Buffer) {
  return buffer.toString('base64url');
}

function fromBase64Url(value: string) {
  return Buffer.from(value, 'base64url');
}

export function createSessionToken(session: MailSession) {
  const key = getEncryptionKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const payload = Buffer.from(JSON.stringify(session), 'utf8');
  const encrypted = Buffer.concat([cipher.update(payload), cipher.final()]);
  const tag = cipher.getAuthTag();

  return ['v1', base64Url(iv), base64Url(tag), base64Url(encrypted)].join('.');
}

export function readSessionToken(token: string): MailSession | null {
  try {
    const [version, ivRaw, tagRaw, encryptedRaw] = token.split('.');
    if (version !== 'v1' || !ivRaw || !tagRaw || !encryptedRaw) return null;

    const key = getEncryptionKey();
    const iv = fromBase64Url(ivRaw);
    const tag = fromBase64Url(tagRaw);
    const encrypted = fromBase64Url(encryptedRaw);
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
    const session = JSON.parse(decrypted.toString('utf8')) as MailSession;

    if (!session.email || !session.password || !session.host) return null;
    if (Date.now() - session.issuedAt > SESSION_TTL_SECONDS * 1000) return null;

    return session;
  } catch {
    return null;
  }
}

export async function setSessionCookie(session: MailSession) {
  const token = createSessionToken(session);
  const cookieStore = await cookies();

  cookieStore.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: SESSION_TTL_SECONDS,
  });
}

export async function getSessionFromCookie() {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  return token ? readSessionToken(token) : null;
}

export async function clearSessionCookie() {
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 0,
  });
}

export function isSameUser(a: string, b: string) {
  const left = Buffer.from(a.trim().toLowerCase());
  const right = Buffer.from(b.trim().toLowerCase());
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}
