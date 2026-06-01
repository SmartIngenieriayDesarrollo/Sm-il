import type { Metadata, Viewport } from 'next';
import { Inter, Space_Grotesk } from 'next/font/google';
import './globals.css';

const sans = Inter({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-sans',
});

const display = Space_Grotesk({
  subsets: ['latin'],
  display: 'swap',
  weight: ['500', '600', '700'],
  variable: '--font-display',
});

export const metadata: Metadata = {
  metadataBase: new URL('https://correo.smartpos.com.co'),
  title: {
    default: 'Correo SmartPOS',
    template: '%s · Correo SmartPOS',
  },
  description:
    'Cliente de correo empresarial para el equipo SmartPOS, conectado a las cuentas del dominio smartpos.com.co.',
  robots: {
    index: false,
    follow: false,
  },
  openGraph: {
    type: 'website',
    locale: 'es_CO',
    url: 'https://correo.smartpos.com.co',
    siteName: 'Correo SmartPOS',
    title: 'Correo SmartPOS',
    description: 'Acceso seguro al correo empresarial de SmartPOS.',
    images: [{ url: '/brand/logo-clean.png', width: 741, height: 633, alt: 'SmartPOS' }],
  },
};

export const viewport: Viewport = {
  themeColor: '#f7fbfd',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es-CO" className={`${sans.variable} ${display.variable}`}>
      <body>{children}</body>
    </html>
  );
}
