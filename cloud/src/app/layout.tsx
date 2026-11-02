import type { ReactNode } from 'react';
import './globals.css';

export const metadata = {
  title: 'Spire bridge',
  description: 'NetBox ↔ Rhombus bridge for the Spire Condominium',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
