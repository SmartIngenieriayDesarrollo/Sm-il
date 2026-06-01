'use client';

import {
  AlertCircle,
  Archive,
  AtSign,
  ChevronLeft,
  CheckCircle2,
  FileText,
  Forward,
  Inbox,
  ListFilter,
  Loader2,
  LogOut,
  Mail,
  MailOpen,
  Menu,
  MoreHorizontal,
  Paperclip,
  PenLine,
  RefreshCw,
  Reply,
  Search,
  Send,
  ShieldAlert,
  Star,
  Trash2,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import { LogoSmartPOS } from '@/components/LogoSmartPOS';
import type { AddressInfo, MailboxInfo, MailboxRole, MessageDetail, MessageListItem } from '@/lib/mail/types';

type SessionUser = {
  email: string;
  host: string;
  imapPort: number;
  smtpPort: number;
};

type SessionResponse =
  | { authenticated: false }
  | { authenticated: true; user: SessionUser };

type LoginForm = {
  email: string;
  password: string;
  host: string;
  imapPort: number;
  smtpPort: number;
};

type ComposeState = {
  open: boolean;
  mode: 'new' | 'reply' | 'forward';
  to: string;
  cc: string;
  bcc: string;
  subject: string;
  body: string;
  files: File[];
  replyToUid?: number;
  replyMailbox?: string;
};

const DEFAULT_LOGIN: LoginForm = {
  email: 'marketing@smartpos.com.co',
  password: '',
  host: 'mail.smartpos.com.co',
  imapPort: 993,
  smtpPort: 465,
};

const EMPTY_COMPOSE: ComposeState = {
  open: false,
  mode: 'new',
  to: '',
  cc: '',
  bcc: '',
  subject: '',
  body: '',
  files: [],
};

const ROLE_LABELS: Record<MailboxRole, string> = {
  inbox: 'Recibidos',
  sent: 'Enviados',
  drafts: 'Borradores',
  archive: 'Archivo',
  trash: 'Papelera',
  junk: 'Spam',
  custom: 'Carpeta',
};

const ROLE_ICONS: Record<MailboxRole, LucideIcon> = {
  inbox: Inbox,
  sent: Send,
  drafts: FileText,
  archive: Archive,
  trash: Trash2,
  junk: ShieldAlert,
  custom: Mail,
};

async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(typeof data.error === 'string' ? data.error : 'Solicitud fallida.');
  }

  return data as T;
}

function addressLabel(addresses: AddressInfo[]) {
  const first = addresses[0];
  if (!first) return 'Sin remitente';
  return first.name || first.address || 'Sin remitente';
}

function addressLine(addresses: AddressInfo[]) {
  return addresses.map((item) => item.name ? `${item.name} <${item.address}>` : item.address).filter(Boolean).join(', ');
}

function formatDate(value: string | null) {
  if (!value) return '';
  const date = new Date(value);
  const now = new Date();
  const sameDay = date.toDateString() === now.toDateString();

  if (sameDay) {
    return new Intl.DateTimeFormat('es-CO', {
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  }

  return new Intl.DateTimeFormat('es-CO', {
    day: '2-digit',
    month: 'short',
  }).format(date);
}

function fullDate(value: string | null) {
  if (!value) return '';
  return new Intl.DateTimeFormat('es-CO', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

function initials(value: string) {
  const parts = value.replace(/[<>"']/g, '').split(/\s+/).filter(Boolean);
  if (!parts.length) return '@';
  return parts.slice(0, 2).map((part) => part[0]?.toUpperCase()).join('');
}

function ensurePrefix(subject: string, prefix: string) {
  return subject.toLowerCase().startsWith(prefix.toLowerCase()) ? subject : `${prefix} ${subject}`;
}

function quoteText(message: MessageDetail) {
  const source = message.text || message.subject || '';
  const lines = source.split(/\r?\n/).slice(0, 80);
  return lines.map((line) => `> ${line}`).join('\n');
}

function draftKey(user?: SessionUser | null) {
  return user ? `smartpos-mail-draft:${user.email}` : '';
}

export default function SmartMailPage() {
  const [status, setStatus] = useState<'checking' | 'guest' | 'ready'>('checking');
  const [user, setUser] = useState<SessionUser | null>(null);
  const [login, setLogin] = useState<LoginForm>(DEFAULT_LOGIN);
  const [loginError, setLoginError] = useState('');
  const [advancedLogin, setAdvancedLogin] = useState(false);
  const [loggingIn, setLoggingIn] = useState(false);

  const [mailboxes, setMailboxes] = useState<MailboxInfo[]>([]);
  const [activeMailbox, setActiveMailbox] = useState('INBOX');
  const [messages, setMessages] = useState<MessageListItem[]>([]);
  const [selected, setSelected] = useState<MessageListItem | null>(null);
  const [detail, setDetail] = useState<MessageDetail | null>(null);
  const [loadingMailboxes, setLoadingMailboxes] = useState(false);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [acting, setActing] = useState(false);
  const [query, setQuery] = useState('');
  const [onlyUnread, setOnlyUnread] = useState(false);
  const [appError, setAppError] = useState('');
  const [appNotice, setAppNotice] = useState('');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [mobileView, setMobileView] = useState<'list' | 'detail'>('list');
  const [compose, setCompose] = useState<ComposeState>(EMPTY_COMPOSE);
  const [sending, setSending] = useState(false);
  const [draftAvailable, setDraftAvailable] = useState(false);

  const loadMailboxes = useCallback(async () => {
    setLoadingMailboxes(true);
    try {
      const data = await apiFetch<{ mailboxes: MailboxInfo[] }>('/api/mailboxes');
      setMailboxes(data.mailboxes);
      return data.mailboxes;
    } finally {
      setLoadingMailboxes(false);
    }
  }, []);

  const loadMessages = useCallback(async (mailbox: string) => {
    setLoadingMessages(true);
    setAppError('');
    try {
      const data = await apiFetch<{ messages: MessageListItem[]; total: number; hasMore: boolean }>(
        `/api/messages?mailbox=${encodeURIComponent(mailbox)}&limit=50`,
      );
      setMessages(data.messages);
      setSelected((current) => current && data.messages.some((message) => message.uid === current.uid) ? current : null);
      setDetail((current) => current && data.messages.some((message) => message.uid === current.uid) ? current : null);
    } catch (error) {
      setAppError(error instanceof Error ? error.message : 'No fue posible cargar mensajes.');
    } finally {
      setLoadingMessages(false);
    }
  }, []);

  const refreshAll = useCallback(async (mailbox = activeMailbox) => {
    try {
      await loadMailboxes();
      await loadMessages(mailbox);
    } catch (error) {
      setAppError(error instanceof Error ? error.message : 'No fue posible actualizar el correo.');
    }
  }, [activeMailbox, loadMailboxes, loadMessages]);

  useEffect(() => {
    let alive = true;

    apiFetch<SessionResponse>('/api/session')
      .then((data) => {
        if (!alive) return;
        if (data.authenticated) {
          setUser(data.user);
          setLogin((current) => ({
            ...current,
            email: data.user.email,
            host: data.user.host,
            imapPort: data.user.imapPort,
            smtpPort: data.user.smtpPort,
          }));
          setStatus('ready');
        } else {
          setStatus('guest');
        }
      })
      .catch(() => {
        if (alive) setStatus('guest');
      });

    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!user) return;
    void refreshAll(activeMailbox);
    const key = draftKey(user);
    setDraftAvailable(Boolean(key && window.localStorage.getItem(key)));
  }, [activeMailbox, refreshAll, user]);

  useEffect(() => {
    if (!compose.open || !user) return;

    const handle = window.setTimeout(() => {
      const { files, ...draft } = compose;
      window.localStorage.setItem(draftKey(user), JSON.stringify(draft));
      setDraftAvailable(true);
      void files;
    }, 500);

    return () => window.clearTimeout(handle);
  }, [compose, user]);

  const filteredMessages = useMemo(() => {
    const normalized = query.trim().toLowerCase();

    return messages.filter((message) => {
      if (onlyUnread && message.seen) return false;
      if (!normalized) return true;

      const haystack = [
        message.subject,
        addressLine(message.from),
        addressLine(message.to),
      ].join(' ').toLowerCase();

      return haystack.includes(normalized);
    });
  }, [messages, onlyUnread, query]);

  const activeMailboxInfo = mailboxes.find((mailbox) => mailbox.path === activeMailbox);

  async function handleLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoggingIn(true);
    setLoginError('');

    try {
      const data = await apiFetch<{ user: SessionUser }>('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(login),
      });

      setUser(data.user);
      setStatus('ready');
      setActiveMailbox('INBOX');
    } catch (error) {
      setLoginError(error instanceof Error ? error.message : 'No fue posible iniciar sesión.');
    } finally {
      setLoggingIn(false);
    }
  }

  async function handleLogout() {
    await apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
    setUser(null);
    setStatus('guest');
    setMailboxes([]);
    setMessages([]);
    setSelected(null);
    setDetail(null);
    setCompose(EMPTY_COMPOSE);
  }

  async function selectMailbox(mailbox: MailboxInfo) {
    setActiveMailbox(mailbox.path);
    setSelected(null);
    setDetail(null);
    setMobileView('list');
    setSidebarOpen(false);
    await loadMessages(mailbox.path);
  }

  async function openMessage(message: MessageListItem) {
    setSelected(message);
    setMobileView('detail');
    setLoadingDetail(true);
    setAppError('');
    setAppNotice('');

    try {
      const data = await apiFetch<{ message: MessageDetail }>(
        `/api/messages/${message.uid}?mailbox=${encodeURIComponent(message.mailbox)}`,
      );
      setDetail(data.message);
      setMessages((current) =>
        current.map((item) => item.uid === message.uid ? { ...item, seen: true, flags: Array.from(new Set([...item.flags, '\\Seen'])) } : item),
      );
      void loadMailboxes();
    } catch (error) {
      setAppError(error instanceof Error ? error.message : 'No fue posible abrir el mensaje.');
    } finally {
      setLoadingDetail(false);
    }
  }

  async function runMessageAction(action: 'read' | 'unread' | 'star' | 'unstar' | 'archive' | 'delete' | 'spam') {
    const target = detail || selected;
    if (!target || acting) return;
    setActing(true);

    try {
      await apiFetch('/api/messages/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, mailbox: target.mailbox, uid: target.uid }),
      });

      if (action === 'archive' || action === 'delete' || action === 'spam') {
        setMessages((current) => current.filter((item) => item.uid !== target.uid));
        setSelected(null);
        setDetail(null);
        setMobileView('list');
      } else {
        setMessages((current) =>
          current.map((item) => {
            if (item.uid !== target.uid) return item;
            if (action === 'read') return { ...item, seen: true };
            if (action === 'unread') return { ...item, seen: false };
            if (action === 'star') return { ...item, flagged: true };
            if (action === 'unstar') return { ...item, flagged: false };
            return item;
          }),
        );
        setDetail((current) => {
          if (!current || current.uid !== target.uid) return current;
          if (action === 'read') return { ...current, seen: true };
          if (action === 'unread') return { ...current, seen: false };
          if (action === 'star') return { ...current, flagged: true };
          if (action === 'unstar') return { ...current, flagged: false };
          return current;
        });
      }

      void refreshAll(activeMailbox);
    } catch (error) {
      setAppError(error instanceof Error ? error.message : 'No fue posible aplicar la acción.');
    } finally {
      setActing(false);
    }
  }

  function openNewCompose() {
    setCompose({ ...EMPTY_COMPOSE, open: true });
  }

  function openReply(message: MessageDetail) {
    const recipient = message.replyTo[0]?.address || message.from[0]?.address || '';
    setCompose({
      ...EMPTY_COMPOSE,
      open: true,
      mode: 'reply',
      to: recipient,
      subject: ensurePrefix(message.subject, 'Re:'),
      body: `\n\nEl ${fullDate(message.date)}, ${addressLabel(message.from)} escribió:\n${quoteText(message)}`,
      replyToUid: message.uid,
      replyMailbox: message.mailbox,
    });
  }

  function openForward(message: MessageDetail) {
    setCompose({
      ...EMPTY_COMPOSE,
      open: true,
      mode: 'forward',
      subject: ensurePrefix(message.subject, 'Fwd:'),
      body: `\n\n---------- Mensaje reenviado ----------\nDe: ${addressLine(message.from)}\nFecha: ${fullDate(message.date)}\nAsunto: ${message.subject}\nPara: ${addressLine(message.to)}\n\n${message.text || ''}`,
    });
  }

  function restoreDraft() {
    if (!user) return;
    const raw = window.localStorage.getItem(draftKey(user));
    if (!raw) return;

    try {
      const draft = JSON.parse(raw) as Omit<ComposeState, 'files'>;
      setCompose({ ...EMPTY_COMPOSE, ...draft, open: true, files: [] });
    } catch {
      window.localStorage.removeItem(draftKey(user));
      setDraftAvailable(false);
    }
  }

  async function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending) return;
    setSending(true);
    setAppError('');
    setAppNotice('');

    const form = new FormData();
    form.set('to', compose.to);
    form.set('cc', compose.cc);
    form.set('bcc', compose.bcc);
    form.set('subject', compose.subject);
    form.set('body', compose.body);
    if (compose.replyToUid) form.set('replyToUid', String(compose.replyToUid));
    if (compose.replyMailbox) form.set('replyMailbox', compose.replyMailbox);
    compose.files.forEach((file) => form.append('attachments', file));

    try {
      const result = await apiFetch<{
        ok: true;
        accepted: string[];
        rejected: string[];
        response: string;
        messageId: string;
        sentMailbox: string | null;
        sentSaved: boolean;
      }>('/api/send', {
        method: 'POST',
        body: form,
      });
      if (user) {
        window.localStorage.removeItem(draftKey(user));
        setDraftAvailable(false);
      }
      setCompose(EMPTY_COMPOSE);
      const acceptedCount = result.accepted.length || 1;
      setAppNotice(
        result.sentSaved
          ? `Correo enviado. SMTP aceptó ${acceptedCount} destinatario${acceptedCount === 1 ? '' : 's'} y se guardó en Enviados.`
          : `Correo enviado. SMTP aceptó ${acceptedCount} destinatario${acceptedCount === 1 ? '' : 's'}, pero no se pudo guardar copia en Enviados.`,
      );
      await refreshAll(activeMailbox);
    } catch (error) {
      setAppError(error instanceof Error ? error.message : 'No fue posible enviar el correo.');
    } finally {
      setSending(false);
    }
  }

  if (status === 'checking') {
    return (
      <main className="grid min-h-screen place-items-center bg-[#f7fbfd]">
        <div className="flex items-center gap-3 text-sm font-semibold text-blue-800">
          <Loader2 className="size-5 animate-spin text-sky-500" />
          Correo SmartPOS
        </div>
      </main>
    );
  }

  if (!user || status === 'guest') {
    return (
      <LoginScreen
        login={login}
        setLogin={setLogin}
        advanced={advancedLogin}
        setAdvanced={setAdvancedLogin}
        error={loginError}
        loading={loggingIn}
        onSubmit={handleLogin}
      />
    );
  }

  return (
    <main className="min-h-screen bg-[#f7fbfd]">
      <header className="flex h-16 items-center gap-3 border-b border-blue-900/10 bg-white px-3 lg:px-5">
        <button
          type="button"
          onClick={() => setSidebarOpen(true)}
          className="grid size-10 place-items-center rounded-lg text-blue-800 hover:bg-sky-50 lg:hidden"
          title="Carpetas"
        >
          <Menu className="size-5" />
        </button>

        <LogoSmartPOS height={38} priority />

        <div className="ml-1 hidden h-8 w-px bg-blue-900/10 sm:block" />

        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-400" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Buscar correo"
            className="h-10 w-full rounded-lg border border-blue-900/10 bg-sky-50/70 pl-9 pr-3 text-sm text-ink-900 outline-none transition focus:border-sky-400 focus:bg-white"
          />
        </div>

        {draftAvailable && (
          <button
            type="button"
            onClick={restoreDraft}
            className="hidden h-10 items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 text-sm font-semibold text-amber-800 hover:bg-amber-100 md:inline-flex"
          >
            <FileText className="size-4" />
            Borrador
          </button>
        )}

        <button
          type="button"
          onClick={() => refreshAll(activeMailbox)}
          disabled={loadingMessages || loadingMailboxes}
          className="grid size-10 place-items-center rounded-lg border border-blue-900/10 bg-white text-blue-800 hover:bg-sky-50 disabled:opacity-50"
          title="Actualizar"
        >
          <RefreshCw className={`size-4 ${loadingMessages || loadingMailboxes ? 'animate-spin' : ''}`} />
        </button>

        <button
          type="button"
          onClick={openNewCompose}
          className="inline-flex h-10 items-center gap-2 rounded-lg bg-grad-brand px-3 text-sm font-bold text-white shadow-[0_10px_24px_rgba(45,193,228,0.25)] hover:brightness-105"
        >
          <PenLine className="size-4" />
          <span className="hidden sm:inline">Redactar</span>
        </button>

        <div className="hidden min-w-0 items-center gap-2 border-l border-blue-900/10 pl-3 lg:flex">
          <div className="grid size-9 shrink-0 place-items-center rounded-lg bg-blue-800 text-xs font-bold text-white">
            {initials(user.email)}
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-bold text-ink-900">{user.email}</p>
            <p className="truncate text-xs text-ink-500">{user.host}</p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleLogout}
          className="grid size-10 place-items-center rounded-lg border border-blue-900/10 bg-white text-blue-800 hover:bg-sky-50"
          title="Salir"
        >
          <LogOut className="size-4" />
        </button>
      </header>

      {appError && (
        <div className="border-b border-red-200 bg-red-50 px-4 py-2 text-sm font-medium text-red-800">
          <span className="inline-flex items-center gap-2">
            <AlertCircle className="size-4" />
            {appError}
          </span>
        </div>
      )}

      {appNotice && (
        <div className="border-b border-emerald-200 bg-emerald-50 px-4 py-2 text-sm font-medium text-emerald-800">
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="size-4" />
            {appNotice}
          </span>
        </div>
      )}

      <div className="grid h-[calc(100vh-4rem)] grid-cols-1 overflow-hidden lg:grid-cols-[260px_390px_minmax(0,1fr)]">
        <MailboxSidebar
          mailboxes={mailboxes}
          active={activeMailbox}
          loading={loadingMailboxes}
          onSelect={selectMailbox}
          className="hidden lg:block"
        />

        {sidebarOpen && (
          <div className="fixed inset-0 z-40 lg:hidden">
            <button
              type="button"
              aria-label="Cerrar carpetas"
              onClick={() => setSidebarOpen(false)}
              className="absolute inset-0 bg-ink-900/30"
            />
            <MailboxSidebar
              mailboxes={mailboxes}
              active={activeMailbox}
              loading={loadingMailboxes}
              onSelect={selectMailbox}
              className="absolute inset-y-0 left-0 w-[min(300px,86vw)] bg-white shadow-2xl"
            />
          </div>
        )}

        <section className={`${mobileView === 'detail' ? 'hidden lg:flex' : 'flex'} min-h-0 flex-col border-r border-blue-900/10 bg-white`}>
          <div className="flex h-14 shrink-0 items-center justify-between border-b border-blue-900/10 px-4">
            <div className="min-w-0">
              <h1 className="truncate font-display text-base font-bold text-ink-900">
                {activeMailboxInfo?.role ? ROLE_LABELS[activeMailboxInfo.role] : activeMailboxInfo?.name || 'Recibidos'}
              </h1>
              <p className="text-xs text-ink-500">{filteredMessages.length} mensajes</p>
            </div>
            <button
              type="button"
              onClick={() => setOnlyUnread((value) => !value)}
              className={`inline-flex h-9 items-center gap-2 rounded-lg border px-3 text-xs font-bold ${
                onlyUnread
                  ? 'border-sky-300 bg-sky-100 text-blue-800'
                  : 'border-blue-900/10 bg-white text-ink-600 hover:bg-sky-50'
              }`}
            >
              <ListFilter className="size-4" />
              No leídos
            </button>
          </div>

          <div className="mail-scrollbar min-h-0 flex-1 overflow-y-auto">
            {loadingMessages ? (
              <LoadingBlock label="Cargando mensajes" />
            ) : filteredMessages.length ? (
              filteredMessages.map((message) => (
                <MessageRow
                  key={`${message.mailbox}-${message.uid}`}
                  message={message}
                  active={selected?.uid === message.uid}
                  onClick={() => openMessage(message)}
                />
              ))
            ) : (
              <EmptyBlock icon={MailOpen} title="Sin mensajes" />
            )}
          </div>
        </section>

        <section className={`${mobileView === 'detail' ? 'flex' : 'hidden lg:flex'} min-w-0 flex-col bg-[#fbfdff]`}>
          <ReaderPane
            detail={detail}
            loading={loadingDetail}
            acting={acting}
            onBack={() => setMobileView('list')}
            onAction={runMessageAction}
            onReply={openReply}
            onForward={openForward}
          />
        </section>
      </div>

      {compose.open && (
        <ComposeWindow
          compose={compose}
          setCompose={setCompose}
          sending={sending}
          user={user}
          onSubmit={sendMessage}
          onClose={() => setCompose((current) => ({ ...current, open: false }))}
        />
      )}
    </main>
  );
}

function LoginScreen({
  login,
  setLogin,
  advanced,
  setAdvanced,
  error,
  loading,
  onSubmit,
}: {
  login: LoginForm;
  setLogin: (value: LoginForm | ((current: LoginForm) => LoginForm)) => void;
  advanced: boolean;
  setAdvanced: (value: boolean) => void;
  error: string;
  loading: boolean;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  return (
    <main className="min-h-screen bg-[linear-gradient(135deg,#f7fbfd_0%,#ffffff_48%,#e5f6fb_100%)]">
      <section className="mx-auto grid min-h-screen w-full max-w-6xl items-center gap-10 px-5 py-10 lg:grid-cols-[1fr_460px]">
        <div className="hidden lg:block">
          <LogoSmartPOS height={82} priority />
          <h1 className="mt-10 max-w-2xl font-display text-5xl font-bold leading-tight tracking-normal text-ink-900">
            Correo SmartPOS
          </h1>
          <p className="mt-4 max-w-xl text-lg leading-8 text-ink-600">
            Acceso privado para el equipo SmartPOS al correo empresarial del dominio smartpos.com.co.
          </p>
          <div className="mt-10 h-px w-64 bg-blue-900/12" />
          <p className="mt-6 text-sm font-semibold text-ink-500">correo.smartpos.com.co</p>
        </div>

        <form
          onSubmit={onSubmit}
          className="w-full rounded-lg border border-blue-900/10 bg-white p-6 shadow-[0_24px_80px_rgba(13,45,77,0.14)] sm:p-8"
        >
          <div className="lg:hidden">
            <LogoSmartPOS height={56} priority />
          </div>
          <div className="mt-7 lg:mt-0">
            <p className="font-display text-2xl font-bold tracking-normal text-ink-900">Ingresar</p>
            <p className="mt-1 text-sm text-ink-500">Usa tu cuenta @smartpos.com.co</p>
          </div>

          <div className="mt-7 space-y-4">
            <label className="block">
              <span className="mb-1.5 block text-sm font-bold text-ink-700">Correo</span>
              <input
                value={login.email}
                onChange={(event) => setLogin((current) => ({ ...current, email: event.target.value }))}
                type="email"
                autoComplete="username"
                className="h-11 w-full rounded-lg border border-blue-900/12 bg-white px-3 text-sm text-ink-900 outline-none transition focus:border-sky-400"
                required
              />
            </label>

            <label className="block">
              <span className="mb-1.5 block text-sm font-bold text-ink-700">Clave</span>
              <input
                value={login.password}
                onChange={(event) => setLogin((current) => ({ ...current, password: event.target.value }))}
                type="password"
                autoComplete="current-password"
                className="h-11 w-full rounded-lg border border-blue-900/12 bg-white px-3 text-sm text-ink-900 outline-none transition focus:border-sky-400"
                required
              />
            </label>

            <button
              type="button"
              onClick={() => setAdvanced(!advanced)}
              className="inline-flex items-center gap-2 rounded-lg px-1 py-1 text-sm font-bold text-blue-700 hover:text-blue-900"
            >
              <AtSign className="size-4" />
              Servidor de correo
            </button>

            {advanced && (
              <div className="grid gap-3 rounded-lg border border-blue-900/10 bg-sky-50/70 p-3 sm:grid-cols-2">
                <label className="block sm:col-span-2">
                  <span className="mb-1 block text-xs font-bold text-ink-600">Host</span>
                  <input
                    value={login.host}
                    onChange={(event) => setLogin((current) => ({ ...current, host: event.target.value }))}
                    className="h-10 w-full rounded-lg border border-blue-900/10 bg-white px-3 text-sm outline-none focus:border-sky-400"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs font-bold text-ink-600">IMAP SSL</span>
                  <input
                    value={login.imapPort}
                    onChange={(event) => setLogin((current) => ({ ...current, imapPort: Number(event.target.value) }))}
                    type="number"
                    className="h-10 w-full rounded-lg border border-blue-900/10 bg-white px-3 text-sm outline-none focus:border-sky-400"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs font-bold text-ink-600">SMTP SSL</span>
                  <input
                    value={login.smtpPort}
                    onChange={(event) => setLogin((current) => ({ ...current, smtpPort: Number(event.target.value) }))}
                    type="number"
                    className="h-10 w-full rounded-lg border border-blue-900/10 bg-white px-3 text-sm outline-none focus:border-sky-400"
                  />
                </label>
              </div>
            )}

            {error && (
              <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-800">
                <AlertCircle className="mt-0.5 size-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-grad-brand px-4 text-sm font-bold text-white shadow-[0_12px_28px_rgba(45,193,228,0.28)] hover:brightness-105 disabled:opacity-70"
            >
              {loading ? <Loader2 className="size-4 animate-spin" /> : <Mail className="size-4" />}
              Entrar
            </button>
          </div>
        </form>
      </section>
    </main>
  );
}

function MailboxSidebar({
  mailboxes,
  active,
  loading,
  onSelect,
  className,
}: {
  mailboxes: MailboxInfo[];
  active: string;
  loading: boolean;
  onSelect: (mailbox: MailboxInfo) => void;
  className?: string;
}) {
  return (
    <aside className={`min-h-0 border-r border-blue-900/10 bg-white ${className || ''}`}>
      <div className="flex h-14 items-center justify-between border-b border-blue-900/10 px-4">
        <p className="font-display text-sm font-bold text-ink-900">Carpetas</p>
        {loading ? <Loader2 className="size-4 animate-spin text-sky-500" /> : <MoreHorizontal className="size-4 text-ink-400" />}
      </div>
      <nav className="mail-scrollbar h-[calc(100%-3.5rem)] overflow-y-auto p-2">
        {mailboxes.map((mailbox) => {
          const Icon = ROLE_ICONS[mailbox.role] || Mail;
          const selected = mailbox.path === active;
          const label = mailbox.role === 'custom' ? mailbox.name : ROLE_LABELS[mailbox.role];

          return (
            <button
              key={mailbox.path}
              type="button"
              onClick={() => onSelect(mailbox)}
              className={`mb-1 flex h-11 w-full items-center gap-3 rounded-lg px-3 text-left text-sm transition ${
                selected
                  ? 'bg-blue-800 text-white shadow-[0_10px_24px_rgba(31,77,122,0.18)]'
                  : 'text-ink-700 hover:bg-sky-50'
              }`}
            >
              <Icon className="size-4 shrink-0" />
              <span className="min-w-0 flex-1 truncate font-semibold">{label}</span>
              {mailbox.unread > 0 && (
                <span className={`grid min-w-6 place-items-center rounded px-1.5 py-0.5 text-xs font-bold ${
                  selected ? 'bg-white/18 text-white' : 'bg-sky-100 text-blue-800'
                }`}>
                  {mailbox.unread}
                </span>
              )}
            </button>
          );
        })}
      </nav>
    </aside>
  );
}

function MessageRow({
  message,
  active,
  onClick,
}: {
  message: MessageListItem;
  active: boolean;
  onClick: () => void;
}) {
  const sender = addressLabel(message.from);

  return (
    <button
      type="button"
      onClick={onClick}
      className={`grid w-full grid-cols-[40px_1fr_auto] gap-3 border-b border-blue-900/8 px-4 py-3 text-left transition ${
        active ? 'bg-sky-100/80' : 'bg-white hover:bg-sky-50/80'
      }`}
    >
      <div className={`grid size-10 place-items-center rounded-lg text-xs font-bold ${
        message.seen ? 'bg-sky-50 text-blue-700 ring-1 ring-sky-200' : 'bg-blue-800 text-white'
      }`}>
        {initials(sender)}
      </div>
      <div className="min-w-0">
        <div className="flex min-w-0 items-center gap-2">
          <p className={`truncate text-sm ${message.seen ? 'font-semibold text-ink-700' : 'font-extrabold text-ink-900'}`}>
            {sender}
          </p>
          {message.flagged && <Star className="size-3.5 shrink-0 fill-amber-400 text-amber-500" />}
        </div>
        <p className={`mt-0.5 truncate text-sm ${message.seen ? 'font-medium text-ink-600' : 'font-bold text-blue-900'}`}>
          {message.subject}
        </p>
        <p className="mt-1 truncate text-xs text-ink-400">
          Para {addressLine(message.to) || 'sin destinatario'}
        </p>
      </div>
      <div className="flex flex-col items-end gap-2">
        <span className={`text-xs ${message.seen ? 'text-ink-400' : 'font-bold text-blue-700'}`}>
          {formatDate(message.date)}
        </span>
        {!message.seen && <span className="size-2 rounded-full bg-sky-500" />}
      </div>
    </button>
  );
}

function ReaderPane({
  detail,
  loading,
  acting,
  onBack,
  onAction,
  onReply,
  onForward,
}: {
  detail: MessageDetail | null;
  loading: boolean;
  acting: boolean;
  onBack: () => void;
  onAction: (action: 'read' | 'unread' | 'star' | 'unstar' | 'archive' | 'delete' | 'spam') => void;
  onReply: (message: MessageDetail) => void;
  onForward: (message: MessageDetail) => void;
}) {
  if (loading) {
    return <LoadingBlock label="Abriendo mensaje" />;
  }

  if (!detail) {
    return (
      <div className="grid min-h-0 flex-1 place-items-center px-6">
        <EmptyBlock icon={MailOpen} title="Selecciona un correo" />
      </div>
    );
  }

  return (
    <>
      <div className="flex h-14 shrink-0 items-center gap-2 border-b border-blue-900/10 bg-white px-3">
        <button
          type="button"
          onClick={onBack}
          className="grid size-9 place-items-center rounded-lg text-blue-800 hover:bg-sky-50 lg:hidden"
          title="Volver"
        >
          <ChevronLeft className="size-5" />
        </button>
        <div className="min-w-0 flex-1" />
        <IconButton title="Responder" icon={Reply} onClick={() => onReply(detail)} />
        <IconButton title="Reenviar" icon={Forward} onClick={() => onForward(detail)} />
        <IconButton
          title={detail.flagged ? 'Quitar destacado' : 'Destacar'}
          icon={Star}
          active={detail.flagged}
          onClick={() => onAction(detail.flagged ? 'unstar' : 'star')}
          disabled={acting}
        />
        <IconButton title="Archivar" icon={Archive} onClick={() => onAction('archive')} disabled={acting} />
        <IconButton title={detail.seen ? 'Marcar no leído' : 'Marcar leído'} icon={detail.seen ? Mail : MailOpen} onClick={() => onAction(detail.seen ? 'unread' : 'read')} disabled={acting} />
        <IconButton title="Spam" icon={ShieldAlert} onClick={() => onAction('spam')} disabled={acting} />
        <IconButton title="Papelera" icon={Trash2} onClick={() => onAction('delete')} disabled={acting} tone="danger" />
      </div>

      <article className="mail-scrollbar min-h-0 flex-1 overflow-y-auto">
        <header className="border-b border-blue-900/10 bg-white px-5 py-5">
          <h2 className="font-display text-2xl font-bold leading-tight text-ink-900">{detail.subject}</h2>
          <div className="mt-4 flex items-start gap-3">
            <div className="grid size-11 shrink-0 place-items-center rounded-lg bg-blue-800 text-sm font-bold text-white">
              {initials(addressLabel(detail.from))}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-bold text-ink-900">{addressLine(detail.from)}</p>
              <p className="mt-1 truncate text-xs text-ink-500">Para {addressLine(detail.to) || 'sin destinatario'}</p>
              {detail.cc.length > 0 && <p className="mt-1 truncate text-xs text-ink-500">CC {addressLine(detail.cc)}</p>}
            </div>
            <time className="hidden shrink-0 text-xs font-semibold text-ink-400 sm:block">{fullDate(detail.date)}</time>
          </div>
        </header>

        {detail.attachments.length > 0 && (
          <div className="border-b border-blue-900/10 bg-sky-50/70 px-5 py-3">
            <div className="flex flex-wrap gap-2">
              {detail.attachments.map((attachment, index) => (
                <a
                  key={`${attachment.filename}-${index}`}
                  href={`/api/messages/${detail.uid}/attachments/${attachment.index}?mailbox=${encodeURIComponent(detail.mailbox)}`}
                  className="inline-flex max-w-full items-center gap-2 rounded-lg border border-blue-900/10 bg-white px-3 py-2 text-xs font-semibold text-ink-700 hover:border-sky-300 hover:bg-sky-50"
                >
                  <Paperclip className="size-3.5 text-blue-700" />
                  <span className="truncate">{attachment.filename}</span>
                </a>
              ))}
            </div>
          </div>
        )}

        <div className="px-5 py-6">
          <div className="mail-message-html max-w-4xl rounded-lg border border-blue-900/8 bg-white p-5 shadow-sm" dangerouslySetInnerHTML={{ __html: detail.html }} />
        </div>
      </article>
    </>
  );
}

function IconButton({
  title,
  icon: Icon,
  onClick,
  active = false,
  disabled = false,
  tone = 'default',
}: {
  title: string;
  icon: LucideIcon;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  tone?: 'default' | 'danger';
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      disabled={disabled}
      className={`grid size-9 place-items-center rounded-lg border transition disabled:opacity-50 ${
        active
          ? 'border-amber-300 bg-amber-50 text-amber-600'
          : tone === 'danger'
            ? 'border-red-200 bg-white text-red-600 hover:bg-red-50'
            : 'border-blue-900/10 bg-white text-blue-800 hover:bg-sky-50'
      }`}
    >
      <Icon className={`size-4 ${active ? 'fill-amber-400' : ''}`} />
    </button>
  );
}

function ComposeWindow({
  compose,
  setCompose,
  sending,
  user,
  onSubmit,
  onClose,
}: {
  compose: ComposeState;
  setCompose: (value: ComposeState | ((current: ComposeState) => ComposeState)) => void;
  sending: boolean;
  user: SessionUser;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onClose: () => void;
}) {
  function update(field: keyof ComposeState, value: string) {
    setCompose((current) => ({ ...current, [field]: value }));
  }

  function onFiles(event: ChangeEvent<HTMLInputElement>) {
    const next = Array.from(event.target.files || []);
    setCompose((current) => ({ ...current, files: [...current.files, ...next] }));
    event.target.value = '';
  }

  function removeFile(index: number) {
    setCompose((current) => ({
      ...current,
      files: current.files.filter((_, currentIndex) => currentIndex !== index),
    }));
  }

  return (
    <div className="fixed inset-x-2 bottom-2 z-50 sm:left-auto sm:right-5 sm:w-[min(620px,calc(100vw-2.5rem))]">
      <form onSubmit={onSubmit} className="overflow-hidden rounded-lg border border-blue-900/12 bg-white shadow-[0_24px_90px_rgba(13,45,77,0.28)]">
        <div className="flex h-12 items-center justify-between bg-blue-900 px-4 text-white">
          <div className="flex items-center gap-2 text-sm font-bold">
            <PenLine className="size-4" />
            {compose.mode === 'reply' ? 'Responder' : compose.mode === 'forward' ? 'Reenviar' : 'Nuevo correo'}
          </div>
          <button type="button" onClick={onClose} className="grid size-8 place-items-center rounded-lg hover:bg-white/10" title="Cerrar">
            <X className="size-4" />
          </button>
        </div>

        <div className="border-b border-blue-900/10 px-4 py-2 text-xs font-semibold text-ink-500">
          De: <span className="text-ink-800">{user.email}</span>
        </div>

        <div className="grid border-b border-blue-900/10">
          <ComposeInput label="Para" value={compose.to} onChange={(value) => update('to', value)} required />
          <ComposeInput label="CC" value={compose.cc} onChange={(value) => update('cc', value)} />
          <ComposeInput label="CCO" value={compose.bcc} onChange={(value) => update('bcc', value)} />
          <input
            value={compose.subject}
            onChange={(event) => update('subject', event.target.value)}
            placeholder="Asunto"
            className="h-10 border-t border-blue-900/8 px-4 text-sm font-semibold text-ink-900 outline-none placeholder:text-ink-400"
          />
        </div>

        <textarea
          value={compose.body}
          onChange={(event) => update('body', event.target.value)}
          placeholder="Mensaje"
          className="mail-scrollbar h-64 w-full resize-none px-4 py-3 text-sm leading-6 text-ink-900 outline-none placeholder:text-ink-400"
          required
        />

        {compose.files.length > 0 && (
          <div className="border-t border-blue-900/10 px-4 py-2">
            <div className="flex flex-wrap gap-2">
              {compose.files.map((file, index) => (
                <span key={`${file.name}-${index}`} className="inline-flex max-w-full items-center gap-2 rounded-lg border border-blue-900/10 bg-sky-50 px-2.5 py-1.5 text-xs font-semibold text-ink-700">
                  <Paperclip className="size-3.5 text-blue-700" />
                  <span className="truncate">{file.name}</span>
                  <button type="button" onClick={() => removeFile(index)} className="text-ink-400 hover:text-red-600" title="Quitar archivo">
                    <X className="size-3.5" />
                  </button>
                </span>
              ))}
            </div>
          </div>
        )}

        <div className="flex items-center justify-between border-t border-blue-900/10 bg-sky-50/60 px-4 py-3">
          <label className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg border border-blue-900/10 bg-white px-3 text-sm font-bold text-blue-800 hover:bg-sky-50">
            <Paperclip className="size-4" />
            Adjuntar
            <input type="file" multiple className="sr-only" onChange={onFiles} />
          </label>

          <button
            type="submit"
            disabled={sending}
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-grad-brand px-4 text-sm font-bold text-white hover:brightness-105 disabled:opacity-70"
          >
            {sending ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
            Enviar
          </button>
        </div>
      </form>
    </div>
  );
}

function ComposeInput({
  label,
  value,
  onChange,
  required = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
}) {
  return (
    <label className="grid grid-cols-[52px_1fr] items-center border-t border-blue-900/8 px-4 first:border-t-0">
      <span className="text-xs font-bold text-ink-500">{label}</span>
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        required={required}
        className="h-10 min-w-0 text-sm text-ink-900 outline-none placeholder:text-ink-400"
      />
    </label>
  );
}

function LoadingBlock({ label }: { label: string }) {
  return (
    <div className="grid min-h-40 place-items-center p-8 text-sm font-semibold text-blue-800">
      <span className="inline-flex items-center gap-2">
        <Loader2 className="size-4 animate-spin text-sky-500" />
        {label}
      </span>
    </div>
  );
}

function EmptyBlock({ icon: Icon, title }: { icon: LucideIcon; title: string }) {
  return (
    <div className="grid place-items-center gap-3 p-8 text-center">
      <div className="grid size-12 place-items-center rounded-lg bg-sky-100 text-blue-700">
        <Icon className="size-5" />
      </div>
      <p className="font-display text-sm font-bold text-ink-700">{title}</p>
    </div>
  );
}
