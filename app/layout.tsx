import './globals.css';
import './workspace.css';
import type { Metadata } from 'next';
import { Toaster } from '@/components/ui/sonner';

export const metadata: Metadata = {
  title: 'Devisia - Générez vos devis BTP en quelques minutes',
  description: 'Structurez et révisez vos devis BTP avec une assistance IA, puis validez chaque information avant utilisation.',
  icons: {
    icon: '/favicon.svg',
  },
};

const isolatedPlansPreview = process.env.NEXT_PUBLIC_PLANS_ISOLATED_PREVIEW === 'true';

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="fr" suppressHydrationWarning>
      <head>
        {!isolatedPlansPreview && (
          <>
            <link rel="preconnect" href="https://fonts.googleapis.com" />
            <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
            <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet" />
          </>
        )}
      </head>
      <body className="font-sans" suppressHydrationWarning>
        {children}
        <Toaster />
      </body>
    </html>
  );
}
