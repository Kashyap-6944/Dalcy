import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Runlet — Live on Publy",
  description: "Demo application published via Publy",
};

export default function InvoiceLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
