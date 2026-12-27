import type { Metadata } from 'next';
import { Inter } from 'next/font/google';
import { StaleServiceWorkerCleanup } from '@/components/stale-sw-cleanup';
import './globals.css';

const inter = Inter({ subsets: ['latin', 'cyrillic'], variable: '--font-inter' });

export const metadata: Metadata = {
  title: 'CRM учебного центра',
  description: 'Лиды, студенты, расписание, посещаемость и оплаты',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru" className={inter.variable}>
      <body className="font-sans antialiased">
        {children}
        <StaleServiceWorkerCleanup />
      </body>
    </html>
  );
}
