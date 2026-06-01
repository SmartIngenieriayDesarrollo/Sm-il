export type MailSession = {
  email: string;
  password: string;
  host: string;
  imapPort: number;
  smtpPort: number;
  issuedAt: number;
};

export type MailboxRole =
  | 'inbox'
  | 'sent'
  | 'drafts'
  | 'archive'
  | 'trash'
  | 'junk'
  | 'custom';

export type MailboxInfo = {
  path: string;
  name: string;
  role: MailboxRole;
  delimiter: string;
  total: number;
  unread: number;
};

export type AddressInfo = {
  name: string;
  address: string;
};

export type MessageListItem = {
  uid: number;
  mailbox: string;
  subject: string;
  from: AddressInfo[];
  to: AddressInfo[];
  date: string | null;
  flags: string[];
  seen: boolean;
  flagged: boolean;
  answered: boolean;
  size: number;
};

export type AttachmentInfo = {
  index: number;
  filename: string;
  contentType: string;
  size: number;
  cid?: string;
};

export type MessageDetail = MessageListItem & {
  cc: AddressInfo[];
  bcc: AddressInfo[];
  replyTo: AddressInfo[];
  text: string;
  html: string;
  attachments: AttachmentInfo[];
};

export type ApiError = {
  error: string;
};
