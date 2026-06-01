import { NextResponse } from 'next/server';
import { jsonError, requireMailSession } from '@/lib/mail/api';
import { displayMailboxName, mailboxRole, sortMailboxes, withImapClient } from '@/lib/mail/imap';
import type { MailboxInfo } from '@/lib/mail/types';

export const runtime = 'nodejs';

export async function GET() {
  const session = await requireMailSession();
  if (session instanceof NextResponse) return session;

  try {
    const mailboxes = await withImapClient(session, async (client) => {
      const list = await client.list();
      const mapped: MailboxInfo[] = [];

      for (const item of list as any[]) {
        if (!item.path) continue;

        const status = await client
          .status(item.path, { messages: true, unseen: true })
          .catch(() => ({ messages: 0, unseen: 0 }));

        mapped.push({
          path: item.path,
          name: displayMailboxName(item.path),
          role: mailboxRole(item.path, item.flags, item.specialUse),
          delimiter: item.delimiter || '/',
          total: Number((status as any)?.messages || 0),
          unread: Number((status as any)?.unseen || 0),
        });
      }

      const hasInbox = mapped.some((mailbox) => mailbox.role === 'inbox');
      if (!hasInbox) {
        const status = await client
          .status('INBOX', { messages: true, unseen: true })
          .catch(() => ({ messages: 0, unseen: 0 }));

        mapped.unshift({
          path: 'INBOX',
          name: 'Recibidos',
          role: 'inbox',
          delimiter: '/',
          total: Number((status as any)?.messages || 0),
          unread: Number((status as any)?.unseen || 0),
        });
      }

      return sortMailboxes(mapped);
    });

    return NextResponse.json({ mailboxes });
  } catch {
    return jsonError('No fue posible cargar las bandejas.', 502);
  }
}
