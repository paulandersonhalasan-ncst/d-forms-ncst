// app/layout.tsx
import './globals.css';
import { ColorSchemeScript, MantineProvider, } from '@mantine/core';
import '@mantine/core/styles.css';
import '@mantine/notifications/styles.css';
import '@mantine/dates/styles.css';
import { Notifications } from '@mantine/notifications';
import './globals.css'; // Isama ang global CSS mo rito
import { theme } from './theme'; // I-import ang theme na ginawa natin sa taas
import { ModalsProvider } from '@mantine/modals'; // 🆕 I-import ito


export const metadata = {
  title: 'NCST D-FORMS',
  description: 'Digital Forms System of National College of Science and Technology',
};

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Napakahalaga nito para sa theme flash prevention bago mag-hydrate */}
        <ColorSchemeScript defaultColorScheme="auto" />
      </head>
      <body>
        <MantineProvider theme={theme} defaultColorScheme="auto">
          <Notifications position="bottom-right" limit={5} zIndex={9000} />
          <ModalsProvider>
            {children}
          </ModalsProvider>
        </MantineProvider>
      </body>
    </html>
  );
}