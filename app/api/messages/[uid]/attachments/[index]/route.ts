import { simpleParser } from 'mailparser';
import { NextResponse } from 'next/server';
import { jsonError, requireMailSession } from '@/lib/mail/api';
import { withImapClient } from '@/lib/mail/imap';

export const runtime = 'nodejs';

type RouteContext = {
  params: Promise<{ uid: string; index: string }>;
};

function contentDisposition(filename: string) {
  const fallback = filename.replace(/[^\w.-]+/g, '_') || 'archivo';
  const encoded = encodeURIComponent(filename);
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

export async function GET(request: Request, context: RouteContext) {
  const session = await requireMailSession();
  if (session instanceof NextResponse) return session;

  const { uid, index } = await context.params;
  const uidNumber = Number(uid);
  const attachmentIndex = Number(index);
  const url = new URL(request.url);
  const mailbox = url.searchParams.get('mailbox') || 'INBOX';

  if (!Number.isFinite(uidNumber) || uidNumber <= 0 || !Number.isInteger(attachmentIndex) || attachmentIndex < 0) {
    return jsonError('Adjunto inválido.');
  }

  try {
    const attachment = await withImapClient(session, async (client) => {
      const lock = await client.getMailboxLock(mailbox);

      try {
        await client.mailboxOpen(mailbox);
        const message = await client.fetchOne(uidNumber.toString(), { source: true, uid: true }, { uid: true });
        if (!message) return null;

        const parsed = await simpleParser((message as any).source);
        return parsed.attachments[attachmentIndex] || null;
      } finally {
        lock.release();
      }
    });

    if (!attachment) return jsonError('Adjunto no encontrado.', 404);

    const body = new Uint8Array(attachment.content);

    return new NextResponse(body, {
      headers: {
        'Content-Type': attachment.contentType || 'application/octet-stream',
        'Content-Length': String(attachment.content.length),
        'Content-Disposition': contentDisposition(attachment.filename || 'archivo'),
        'Cache-Control': 'private, max-age=60',
      },
    });
  } catch {
    return jsonError('No fue posible descargar el adjunto.', 502);
  }
}
