import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import NavBar from "@/components/NavBar";
import AccessProvider, { type ClientAccess } from "@/components/AccessProvider";
import { getCurrentUser } from "@/lib/access";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Sky2C TMS",
  description: "Sky2C TMS — Domestic Warehouse shipment management",
};

async function loadAccess(): Promise<ClientAccess | null> {
  try {
    const user = await getCurrentUser();
    if (!user) return null;
    return {
      name: user.displayName || user.email,
      email: user.email,
      roleName: user.roleName,
      fullAccess: user.fullAccess,
      permissions: [...user.permissions],
      mustChangePassword: user.mustChangePassword,
    };
  } catch (err) {
    console.error("[layout] couldn't load access:", err);
    return null;
  }
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const access = await loadAccess();
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-surface text-ink">
        <NavBar access={access} />
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6">
          <AccessProvider access={access}>{children}</AccessProvider>
        </main>
      </body>
    </html>
  );
}
