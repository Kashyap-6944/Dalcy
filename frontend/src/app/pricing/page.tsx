import type { Metadata } from "next";
import { PricingView } from "@/components/pricing/PricingView";

export const metadata: Metadata = {
  title: "Publy Pricing — Publish and Share Software",
  description:
    "Simple plans for publishing and sharing your software with Publy.",
  openGraph: {
    title: "Publy Pricing — Publish and Share Software",
    description:
      "Simple plans for publishing and sharing your software with Publy.",
    url: "/pricing",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Publy Pricing — Publish and Share Software",
    description:
      "Simple plans for publishing and sharing your software with Publy.",
  },
};

export default function PricingPage() {
  return <PricingView />;
}
