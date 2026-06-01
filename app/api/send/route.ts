import { randomBytes } from 'crypto';
import nodemailer from 'nodemailer';
import type { SendMailOptions } from 'nodemailer';
import { NextResponse } from 'next/server';
import { jsonError, requireMailSession } from '@/lib/mail/api';
import { encodeHeader, foldBase64, sanitizeEmailHtml, textToHtml } from '@/lib/mail/mime';
import {
  displayMailboxName,
  findMailboxByRole,
  folderFallbackName,
  mailboxRole,
  sortMailboxes,
  withImapClient,
} from '@/lib/mail/imap';
import type { MailboxInfo } from '@/lib/mail/types';

export const runtime = 'nodejs';

function field(form: FormData, name: string) {
  const value = form.get(name);
  return typeof value === 'string' ? value.trim() : '';
}

function splitRecipients(value: string) {
  return value
    .split(/[,\n;]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function htmlFromText(text: string) {
  return textToHtml(text || '').replace(/<p>/g, '<p style="margin:0 0 12px">');
}

function buildSentCopy({
  from,
  to,
  cc,
  bcc,
  subject,
  html,
}: {
  from: string;
  to: string[];
  cc: string[];
  bcc: string[];
  subject: string;
  html: string;
}) {
  const domain = from.split('@')[1] || 'smartpos.com.co';
  const messageId = `${Date.now()}.${randomBytes(8).toString('hex')}@${domain}`;
  const headers = [
    `From: ${from}`,
    `To: ${to.join(', ')}`,
    cc.length ? `Cc: ${cc.join(', ')}` : '',
    bcc.length ? `Bcc: ${bcc.join(', ')}` : '',
    `Subject: ${encodeHeader(subject || '(Sin asunto)')}`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${messageId}>`,
    'MIME-Version: 1.0',
    'Content-Type: text/html; charset=utf-8',
    'Content-Transfer-Encoding: base64',
  ].filter(Boolean);

  return `${headers.join('\r\n')}\r\n\r\n${foldBase64(Buffer.from(html, 'utf8').toString('base64'))}`;
}

async function generatedRawMessage(mailOptions: SendMailOptions) {
  const streamTransport = nodemailer.createTransport({
    streamTransport: true,
    buffer: true,
    newline: 'windows',
  });
  const info = await streamTransport.sendMail(mailOptions);
  return Buffer.isBuffer(info.message) ? info.message : Buffer.from(String(info.message || ''));
}

async function sentMailbox(session: any) {
  return withImapClient(session, async (client) => {
    const list = await client.list();
    const mailboxes: MailboxInfo[] = (list as any[])
      .filter((item) => item.path)
      .map((item) => ({
        path: item.path,
        name: displayMailboxName(item.path),
        role: mailboxRole(item.path, item.flags, item.specialUse),
        delimiter: item.delimiter || '/',
        total: 0,
        unread: 0,
      }));

    const sorted = sortMailboxes(mailboxes);
    const existing = findMailboxByRole(sorted, 'sent');
    if (existing) return existing;

    const fallback = folderFallbackName('sent');
    await client.mailboxCreate(fallback).catch(() => undefined);
    return fallback;
  });
}

export async function POST(request: Request) {
  const session = await requireMailSession();
  if (session instanceof NextResponse) return session;

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return jsonError('Solicitud inválida.');
  }

  const to = splitRecipients(field(form, 'to'));
  const cc = splitRecipients(field(form, 'cc'));
  const bcc = splitRecipients(field(form, 'bcc'));
  const subject = field(form, 'subject');
  const body = field(form, 'body');
  const replyToUid = field(form, 'replyToUid');
  const replyMailbox = field(form, 'replyMailbox');

  if (!to.length && !cc.length && !bcc.length) {
    return jsonError('Agrega al menos un destinatario.');
  }

  if (!body.trim()) {
    return jsonError('El mensaje no puede ir vacío.');
  }

  const files = form
    .getAll('attachments')
    .filter((value): value is File => typeof value === 'object' && value !== null && 'arrayBuffer' in value);

  const attachments = await Promise.all(
    files.map(async (file) => ({
      filename: file.name,
      content: Buffer.from(await file.arrayBuffer()),
      contentType: file.type || undefined,
    })),
  );

  const html = sanitizeEmailHtml(htmlFromText(body));
  const mailOptions: SendMailOptions = {
    from: session.email,
    sender: session.email,
    to,
    cc: cc.length ? cc : undefined,
    bcc: bcc.length ? bcc : undefined,
    subject: subject || '(Sin asunto)',
    text: body,
    html,
    attachments,
    envelope: {
      from: session.email,
      to: [...to, ...cc, ...bcc],
    },
  };

  const transport = nodemailer.createTransport({
    host: session.host,
    port: session.smtpPort,
    secure: true,
    auth: {
      user: session.email,
      pass: session.password,
    },
    tls: {
      rejectUnauthorized: process.env.MAIL_TLS_REJECT_UNAUTHORIZED !== '0',
    },
  });

  try {
    await transport.verify();
    const info = await transport.sendMail(mailOptions);
    const rejected = (info.rejected || []).map(String);

    if (rejected.length) {
      return jsonError(`SMTP rechazó estos destinatarios: ${rejected.join(', ')}`, 502);
    }

    const sentPath = await sentMailbox(session).catch(() => null);
    let sentSaved = false;

    if (sentPath) {
      const raw = attachments.length
        ? await generatedRawMessage(mailOptions)
        : Buffer.from(buildSentCopy({ from: session.email, to, cc, bcc, subject, html }));
      await withImapClient(session, async (client) => {
        await client.append(sentPath, raw, ['\\Seen']);
        sentSaved = true;
      }).catch((error) => {
        console.warn('[mail:send] SMTP accepted, but sent copy was not saved', {
          user: session.email,
          sentPath,
          error: error instanceof Error ? error.message : String(error),
        });
      });
    }

    if (replyToUid && replyMailbox) {
      await withImapClient(session, async (client) => {
        const lock = await client.getMailboxLock(replyMailbox);
        try {
          await client.mailboxOpen(replyMailbox);
          await client.messageFlagsAdd(replyToUid, ['\\Answered'], { uid: true });
        } finally {
          lock.release();
        }
      }).catch(() => undefined);
    }

    console.info('[mail:send] accepted', {
      user: session.email,
      accepted: info.accepted,
      rejected: info.rejected,
      response: info.response,
      messageId: info.messageId,
      sentPath,
      sentSaved,
    });

    return NextResponse.json({
      ok: true,
      accepted: info.accepted || [],
      rejected,
      response: info.response || '',
      messageId: info.messageId || '',
      sentMailbox: sentPath,
      sentSaved,
    });
  } catch (error) {
    console.error('[mail:send] failed', {
      user: session.email,
      error: error instanceof Error ? error.message : String(error),
    });
    return jsonError(
      error instanceof Error && error.message ? `No fue posible enviar el correo: ${error.message}` : 'No fue posible enviar el correo. Revisa destinatarios y conexión SMTP.',
      502,
    );
  }
}
