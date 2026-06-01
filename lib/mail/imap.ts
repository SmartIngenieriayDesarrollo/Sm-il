import { ImapFlow } from 'imapflow';
import type { AddressInfo, MailSession, MailboxInfo, MailboxRole, MessageListItem } from './types';

type ImapAddress = {
  name?: string;
  address?: string;
};

export function createImapClient(session: MailSession) {
  return new ImapFlow({
    host: session.host,
    port: session.imapPort,
    secure: true,
    auth: {
      user: session.email,
      pass: session.password,
    },
    tls: {
      rejectUnauthorized: process.env.MAIL_TLS_REJECT_UNAUTHORIZED !== '0',
    },
    logger: false,
  });
}

export async function withImapClient<T>(session: MailSession, handler: (client: ImapFlow) => Promise<T>) {
  const client = createImapClient(session);
  await client.connect();

  try {
    return await handler(client);
  } finally {
    await client.logout().catch(() => undefined);
  }
}

export function normalizeAddressList(list?: ImapAddress[] | null): AddressInfo[] {
  return (list || [])
    .map((item) => ({
      name: item.name || '',
      address: item.address || '',
    }))
    .filter((item) => item.name || item.address);
}

export function displayMailboxName(path: string) {
  const parts = path.split(/[/.]/).filter(Boolean);
  return parts[parts.length - 1] || path;
}

export function mailboxRole(path: string, flags?: Iterable<string>, specialUse?: string): MailboxRole {
  const marker = `${specialUse || ''} ${Array.from(flags || []).join(' ')} ${path}`.toLowerCase();

  if (marker.includes('\\inbox') || path.toUpperCase() === 'INBOX') return 'inbox';
  if (marker.includes('\\sent') || /\b(sent|sent items|enviados)\b/i.test(path)) return 'sent';
  if (marker.includes('\\drafts') || /\b(drafts|borradores)\b/i.test(path)) return 'drafts';
  if (marker.includes('\\archive') || /\b(archive|archives|archivados)\b/i.test(path)) return 'archive';
  if (marker.includes('\\trash') || /\b(trash|deleted|papelera|eliminados)\b/i.test(path)) return 'trash';
  if (marker.includes('\\junk') || /\b(junk|spam|correo no deseado)\b/i.test(path)) return 'junk';
  return 'custom';
}

export function sortMailboxes(mailboxes: MailboxInfo[]) {
  const order: Record<MailboxRole, number> = {
    inbox: 0,
    sent: 1,
    drafts: 2,
    archive: 3,
    junk: 4,
    trash: 5,
    custom: 6,
  };

  return [...mailboxes].sort((a, b) => {
    const roleDiff = order[a.role] - order[b.role];
    return roleDiff || a.name.localeCompare(b.name, 'es');
  });
}

export function normalizeMessage(raw: any, mailbox: string): MessageListItem {
  const flags = Array.from(raw.flags || []).map(String);

  return {
    uid: Number(raw.uid),
    mailbox,
    subject: raw.envelope?.subject || '(Sin asunto)',
    from: normalizeAddressList(raw.envelope?.from),
    to: normalizeAddressList(raw.envelope?.to),
    date: raw.envelope?.date ? new Date(raw.envelope.date).toISOString() : raw.internalDate?.toISOString?.() || null,
    flags,
    seen: flags.includes('\\Seen'),
    flagged: flags.includes('\\Flagged'),
    answered: flags.includes('\\Answered'),
    size: Number(raw.size || 0),
  };
}

export function findMailboxByRole(mailboxes: MailboxInfo[], role: MailboxRole) {
  return mailboxes.find((mailbox) => mailbox.role === role)?.path;
}

export function folderFallbackName(role: Extract<MailboxRole, 'archive' | 'trash' | 'junk' | 'sent'>) {
  if (role === 'archive') return 'Archive';
  if (role === 'trash') return 'Trash';
  if (role === 'junk') return 'Junk';
  return 'Sent';
}
