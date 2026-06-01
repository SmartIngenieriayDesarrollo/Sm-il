import { NextResponse } from 'next/server';
import { getSessionFromCookie } from './session';
import type { MailSession } from './types';

export function jsonError(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

export async function requireMailSession(): Promise<MailSession | NextResponse> {
  const session = await getSessionFromCookie();
  if (!session) return jsonError('La sesión expiró. Vuelve a iniciar sesión.', 401);
  return session;
}

export function connectionErrorMessage(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);

  if (/authentication|invalid credentials|login failed|auth/i.test(message)) {
    return 'No fue posible iniciar sesión. Revisa el correo y la contraseña.';
  }

  if (/certificate|self-signed|tls/i.test(message)) {
    return 'El servidor rechazó la conexión TLS. Revisa el certificado del servidor de correo.';
  }

  if (/timeout|timed out|econnrefused|enotfound|eai_again/i.test(message)) {
    return 'No fue posible conectar con el servidor de correo. Revisa host, puertos y DNS.';
  }

  return 'El servidor de correo respondió con un error inesperado.';
}
