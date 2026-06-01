import { NextResponse } from 'next/server';
import { jsonError, requireMailSession } from '@/lib/mail/api';
import {
  displayMailboxName,
  findMailboxByRole,
  folderFallbackName,
  mailboxRole,
  sortMailboxes,
  withImapClient,
} from '@/lib/mail/imap';
import type { MailboxInfo, MailboxRole } from '@/lib/mail/types';

export const runtime = 'nodejs';

type ActionBody = {
  mailbox?: string;
  uid?: number;
  action?: 'read' | 'unread' | 'star' | 'unstar' | 'archive' | 'delete' | 'spam' | 'move';
  target?: string;
};

async function listMailboxes(client: any): Promise<MailboxInfo[]> {
  const list = await client.list();
  const mapped: MailboxInfo[] = [];

  for (const item of list as any[]) {
    if (!item.path) continue;
    mapped.push({
      path: item.path,
      name: displayMailboxName(item.path),
      role: mailboxRole(item.path, item.flags, item.specialUse),
      delimiter: item.delimiter || '/',
      total: 0,
      unread: 0,
    });
  }

  return sortMailboxes(mapped);
}

async function ensureTargetMailbox(client: any, mailboxes: MailboxInfo[], role: Extract<MailboxRole, 'archive' | 'trash' | 'junk'>) {
  const existing = findMailboxByRole(mailboxes, role);
  if (existing) return existing;

  const fallback = folderFallbackName(role);
  await client.mailboxCreate(fallback).catch(() => undefined);
  return fallback;
}

export async function POST(request: Request) {
  const session = await requireMailSession();
  if (session instanceof NextResponse) return session;

  let body: ActionBody;
  try {
    body = (await request.json()) as ActionBody;
  } catch {
    return jsonError('Solicitud inválida.');
  }

  const mailbox = body.mailbox || 'INBOX';
  const uid = Number(body.uid);
  const action = body.action;

  if (!Number.isFinite(uid) || uid <= 0 || !action) {
    return jsonError('Acción inválida.');
  }

  try {
    await withImapClient(session, async (client) => {
      const lock = await client.getMailboxLock(mailbox);

      try {
        await client.mailboxOpen(mailbox);

        if (action === 'read') {
          await client.messageFlagsAdd(uid.toString(), ['\\Seen'], { uid: true });
          return;
        }

        if (action === 'unread') {
          await client.messageFlagsRemove(uid.toString(), ['\\Seen'], { uid: true });
          return;
        }

        if (action === 'star') {
          await client.messageFlagsAdd(uid.toString(), ['\\Flagged'], { uid: true });
          return;
        }

        if (action === 'unstar') {
          await client.messageFlagsRemove(uid.toString(), ['\\Flagged'], { uid: true });
          return;
        }

        if (action === 'move') {
          if (!body.target) throw new Error('Missing target');
          await client.messageMove(uid.toString(), body.target, { uid: true });
          return;
        }

        const mailboxes = await listMailboxes(client);

        if (action === 'archive') {
          const target = await ensureTargetMailbox(client, mailboxes, 'archive');
          await client.messageMove(uid.toString(), target, { uid: true });
          return;
        }

        if (action === 'spam') {
          const target = await ensureTargetMailbox(client, mailboxes, 'junk');
          await client.messageMove(uid.toString(), target, { uid: true });
          return;
        }

        if (action === 'delete') {
          const target = await ensureTargetMailbox(client, mailboxes, 'trash');
          if (target === mailbox) {
            await client.messageDelete(uid.toString(), { uid: true });
          } else {
            await client.messageMove(uid.toString(), target, { uid: true });
          }
        }
      } finally {
        lock.release();
      }
    });

    return NextResponse.json({ ok: true });
  } catch {
    return jsonError('No fue posible aplicar la acción al mensaje.', 502);
  }
}
