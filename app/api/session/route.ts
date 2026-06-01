import { NextResponse } from 'next/server';
import { getSessionFromCookie } from '@/lib/mail/session';

export const runtime = 'nodejs';

export async function GET() {
  const session = await getSessionFromCookie();

  if (!session) {
    return NextResponse.json({ authenticated: false });
  }

  return NextResponse.json({
    authenticated: true,
    user: {
      email: session.email,
      host: session.host,
      imapPort: session.imapPort,
      smtpPort: session.smtpPort,
    },
  });
}
