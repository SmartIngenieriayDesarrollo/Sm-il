import sanitizeHtml from 'sanitize-html';
import type { ParsedMail } from 'mailparser';
import type { AttachmentInfo } from './types';

const allowedTags = sanitizeHtml.defaults.allowedTags.concat([
  'img',
  'h1',
  'h2',
  'h3',
  'h4',
  'table',
  'thead',
  'tbody',
  'tr',
  'th',
  'td',
  'hr',
  'pre',
  'code',
]);

export function sanitizeEmailHtml(html: string) {
  return sanitizeHtml(html, {
    allowedTags,
    allowedAttributes: {
      a: ['href', 'name', 'target', 'rel'],
      img: ['src', 'alt', 'title', 'width', 'height'],
      table: ['border', 'cellpadding', 'cellspacing', 'width'],
      td: ['align', 'valign', 'width', 'colspan', 'rowspan'],
      th: ['align', 'valign', 'width', 'colspan', 'rowspan'],
      '*': ['style'],
    },
    allowedStyles: {
      '*': {
        color: [/^#(0x)?[0-9a-f]+$/i, /^rgb\(/, /^rgba\(/],
        'background-color': [/^#(0x)?[0-9a-f]+$/i, /^rgb\(/, /^rgba\(/],
        'font-size': [/^\d+(?:px|em|rem|%)$/],
        'font-weight': [/^\d+$/, /^(bold|normal)$/],
        'text-align': [/^(left|right|center|justify)$/],
        'text-decoration': [/^(none|underline)$/],
      },
    },
    allowedSchemes: ['http', 'https', 'mailto', 'cid', 'data'],
    transformTags: {
      a: sanitizeHtml.simpleTransform('a', {
        target: '_blank',
        rel: 'noopener noreferrer',
      }),
    },
  });
}

export function textToHtml(text: string) {
  return sanitizeHtml(text)
    .split(/\r?\n/)
    .map((line) => (line.trim() ? `<p>${line}</p>` : '<br>'))
    .join('');
}

export function attachmentsFromParsed(mail: ParsedMail): AttachmentInfo[] {
  return (mail.attachments || []).map((attachment, index) => ({
    index,
    filename: attachment.filename || 'archivo',
    contentType: attachment.contentType || 'application/octet-stream',
    size: attachment.size || attachment.content?.length || 0,
    cid: attachment.cid || undefined,
  }));
}

export function encodeHeader(value: string) {
  return `=?UTF-8?B?${Buffer.from(value, 'utf8').toString('base64')}?=`;
}

export function foldBase64(value: string) {
  return value.match(/.{1,76}/g)?.join('\r\n') || '';
}
