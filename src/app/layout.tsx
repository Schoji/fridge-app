import type { Metadata, Viewport } from "next";
import "./globals.css";
import BottomNav from "./bottom-nav";

export const metadata: Metadata = {
  title: "Lodówka",
  description: "Śledź produkty w lodówce i ich daty ważności",
  icons: {
    icon: [
      { url: "/favicon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/favicon-16.png", sizes: "16x16", type: "image/png" },
      { url: "/favicon.ico" },
    ],
    apple: "/apple-touch-icon.png",
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Lodówka",
  },
};

export const viewport: Viewport = {
  themeColor: "#897098",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pl" className="h-full">
      <body className="min-h-full bg-tlo text-tekst antialiased">
        {children}
        <BottomNav />
      </body>
    </html>
  );
}
