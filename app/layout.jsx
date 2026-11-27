import { Manrope, IBM_Plex_Mono } from 'next/font/google';
import './globals.css';
import './components.css';
import './pages.css';

const manrope = Manrope({
  subsets: ['latin'],
  variable: '--font-manrope',
  display: 'swap',
  weight: ['400', '500', '600', '700'],
});

const plexMono = IBM_Plex_Mono({
  subsets: ['latin'],
  variable: '--font-plex-mono',
  display: 'swap',
  weight: ['400', '500'],
});

export const metadata = {
  title: {
    default: 'SolarChain — P2P solar energy microgrid',
    template: '%s · SolarChain',
  },
  description:
    'A local peer-to-peer solar energy sharing and micro-billing platform powered by a Solidity smart contract.',
  applicationName: 'SolarChain',
};

export const viewport = {
  themeColor: '#f6f6f1',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }) {
  return (
    <html lang="en" className={`${manrope.variable} ${plexMono.variable}`}>
      <body>{children}</body>
    </html>
  );
}
