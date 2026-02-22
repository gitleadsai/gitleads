import type { Metadata } from "next";
import Providers from "@/app/providers";
import "./globals.css";

export const metadata: Metadata = {
  title: "Git Leads | GitHub Outreach Campaigns",
  description:
    "Run GitHub search campaigns, enrich with Apollo, and launch outreach from one workflow.",
  icons: {
    icon: [
      { url: "/favicon.svg?v=octopus-20260222", type: "image/svg+xml" },
      {
        url: "/favicon-octopus-32.png?v=octopus-20260222",
        sizes: "32x32",
        type: "image/png",
      },
      {
        url: "/favicon-octopus-192.png?v=octopus-20260222",
        sizes: "192x192",
        type: "image/png",
      },
    ],
    shortcut: "/favicon-octopus-32.png?v=octopus-20260222",
    apple: "/favicon-octopus-180.png?v=octopus-20260222",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
