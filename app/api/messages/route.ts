import { NextResponse } from 'next/server';
import { jsonError, requireMailSession } from '@/lib/mail/api';
import { normalizeMessage, withImapClient } from '@/lib/mail/imap';

export const runtime = 'nodejs';

function readPositiveInt(value: string | null, fallback: number, max: number) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return Math.min(Math.floor(parsed), max);
}

export async function GET(request: Request) {
  const session = await requireMailSession();
  if (session instanceof NextResponse) return session;

  const url = new URL(request.url);
  const mailbox = url.searchParams.get('mailbox') || 'INBOX';
  const page = readPositiveInt(url.searchParams.get('page'), 1, 1000);
  const limit = readPositiveInt(url.searchParams.get('limit'), 30, 100);

  try {
    const payload = await withImapClient(session, async (client) => {
      const lock = await client.getMailboxLock(mailbox);

      try {
        const box = await client.mailboxOpen(mailbox);
        const total = Number(box.exists || 0);
        const end = Math.max(0, total - (page - 1) * limit);
        const start = Math.max(1, end - limit + 1);

        if (!total || end < start) {
          return { messages: [], total, page, limit, hasMore: false };
        }

        const messages = [];
        for await (const message of client.fetch(`${start}:${end}`, {
          envelope: true,
          flags: true,
          internalDate: true,
          size: true,
          uid: true,
        })) {
          messages.push(normalizeMessage(message, mailbox));
        }

        messages.sort((a, b) => b.uid - a.uid);

        return {
          messages,
          total,
          page,
          limit,
          hasMore: start > 1,
        };
      } finally {
        lock.release();
      }
    });

    return NextResponse.json(payload);
  } catch {
    return jsonError('No fue posible cargar los mensajes.', 502);
  }
}
