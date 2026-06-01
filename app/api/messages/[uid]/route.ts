import { simpleParser } from 'mailparser';
import { NextResponse } from 'next/server';
import { jsonError, requireMailSession } from '@/lib/mail/api';
import { attachmentsFromParsed, sanitizeEmailHtml, textToHtml } from '@/lib/mail/mime';
import { normalizeAddressList, normalizeMessage, withImapClient } from '@/lib/mail/imap';

export const runtime = 'nodejs';

type RouteContext = {
  params: Promise<{ uid: string }>;
};

export async function GET(request: Request, context: RouteContext) {
  const session = await requireMailSession();
  if (session instanceof NextResponse) return session;

  const { uid } = await context.params;
  const uidNumber = Number(uid);
  const url = new URL(request.url);
  const mailbox = url.searchParams.get('mailbox') || 'INBOX';

  if (!Number.isFinite(uidNumber) || uidNumber <= 0) {
    return jsonError('Mensaje inválido.');
  }

  try {
    const detail = await withImapClient(session, async (client) => {
      const lock = await client.getMailboxLock(mailbox);

      try {
        await client.mailboxOpen(mailbox);
        const message = await client.fetchOne(
          uidNumber.toString(),
          {
            envelope: true,
            flags: true,
            internalDate: true,
            size: true,
            source: true,
            uid: true,
          },
          { uid: true },
        );

        if (!message) return null;

        const parsed = await simpleParser((message as any).source);
        const base = normalizeMessage(message, mailbox);

        if (!base.seen) {
          await client.messageFlagsAdd(uidNumber.toString(), ['\\Seen'], { uid: true });
          base.flags = Array.from(new Set([...base.flags, '\\Seen']));
          base.seen = true;
        }

        const rawHtml = typeof parsed.html === 'string' && parsed.html.trim()
          ? parsed.html
          : textToHtml(parsed.text || '');

        return {
          ...base,
          cc: normalizeAddressList((message as any).envelope?.cc),
          bcc: normalizeAddressList((message as any).envelope?.bcc),
          replyTo: normalizeAddressList((message as any).envelope?.replyTo),
          text: parsed.text || '',
          html: sanitizeEmailHtml(rawHtml),
          attachments: attachmentsFromParsed(parsed),
        };
      } finally {
        lock.release();
      }
    });

    if (!detail) return jsonError('Mensaje no encontrado.', 404);
    return NextResponse.json({ message: detail });
  } catch {
    return jsonError('No fue posible abrir el mensaje.', 502);
  }
}
