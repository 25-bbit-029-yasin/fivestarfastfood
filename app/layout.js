// The Five Star pages are complete HTML documents served by route handlers (see app/route.js),
// so this layout is only required by the Next.js App Router and is never rendered.
export const metadata = { title: 'Five Star Fast Food & Kashmiri Barfi' };
export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
