# Correo SmartPOS

Cliente web de correo para `correo.smartpos.com.co`, conectado por servidor a las cuentas IMAP/SMTP del dominio `smartpos.com.co`.

## Stack

- Next.js App Router
- Tailwind CSS v4
- IMAP: `imapflow`
- SMTP: `nodemailer`
- Parseo seguro de email: `mailparser` + `sanitize-html`

## Desarrollo

```bash
pnpm install
pnpm dev
```

La app local corre en `http://localhost:3040`.

## Variables de entorno

Copia `.env.example` a `.env.local` para desarrollo o configura estas variables en el hosting:

```bash
MAIL_SESSION_SECRET=
MAIL_HOST=mail.smartpos.com.co
MAIL_IMAP_PORT=993
MAIL_SMTP_PORT=465
MAIL_TLS_REJECT_UNAUTHORIZED=1
```

`MAIL_SESSION_SECRET` es obligatorio en producción. Genera uno así:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

## Despliegue

Esta app requiere ejecución Node.js porque las rutas API se conectan a IMAP/SMTP. No usar `next export` ni hosting estático.

Comandos recomendados:

```bash
pnpm install --prod=false
pnpm build
pnpm start
```

El servidor escucha por defecto en el puerto `3040`. En cPanel/Node App o proxy de hosting, apunta `https://correo.smartpos.com.co` a ese proceso.

## Seguridad

- La clave del correo no está hardcodeada en el código.
- La sesión se guarda en cookie `httpOnly`, cifrada con AES-GCM.
- En producción, la cookie se marca como `secure`.
- El HTML de los correos se sanitiza antes de renderizarse.
