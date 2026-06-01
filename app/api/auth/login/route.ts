import { NextResponse } from 'next/server';
import { connectionErrorMessage, jsonError } from '@/lib/mail/api';
import { getMailDefaults, setSessionCookie } from '@/lib/mail/session';
import { withImapClient } from '@/lib/mail/imap';
import type { MailSession } from '@/lib/mail/types';

export const runtime = 'nodejs';

type LoginBody = {
  email?: string;
  password?: string;
  host?: string;
  imapPort?: number;
  smtpPort?: number;
};

export async function POST(request: Request) {
  let body: LoginBody;

  try {
    body = (await request.json()) as LoginBody;
  } catch {
    return jsonError('Solicitud inválida.');
  }

  const defaults = getMailDefaults();
  const email = body.email?.trim().toLowerCase();
  const password = body.password || '';
  const host = body.host?.trim() || defaults.host;
  const imapPort = Number(body.imapPort || defaults.imapPort);
  const smtpPort = Number(body.smtpPort || defaults.smtpPort);

  if (!email || !password) {
    return jsonError('Correo y contraseña son obligatorios.');
  }

  if (!email.endsWith('@smartpos.com.co')) {
    return jsonError('Usa una cuenta empresarial @smartpos.com.co.');
  }

  const session: MailSession = {
    email,
    password,
    host,
    imapPort,
    smtpPort,
    issuedAt: Date.now(),
  };

  try {
    await withImapClient(session, async (client) => {
      await client.noop();
    });
  } catch (error) {
    return jsonError(connectionErrorMessage(error), 401);
  }

  await setSessionCookie(session);

  return NextResponse.json({
    user: {
      email,
      host,
      imapPort,
      smtpPort,
    },
  });
}
