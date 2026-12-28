import { Suspense } from "react";
import type { Metadata } from "next";
import "./globals.css";
import { BrandingProvider } from "@/src/components/factory/branding-provider";

export const metadata: Metadata = {
  title: { default: "Ionflow Factory", template: "%s | Ionflow Factory" },
  description: "Reusable factory interface · fictional demo data only",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="th">
      <body>
        <Suspense fallback={<div role="status" className="p-6">กำลังโหลด…</div>}>
          <BrandingProvider>{children}</BrandingProvider>
        </Suspense>
      </body>
    </html>
  );
}
