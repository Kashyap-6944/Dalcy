import type { Metadata } from "next";
import { Navbar } from "@/components/Navbar";
import { Hero } from "@/components/landing/Hero";
import { Bottleneck } from "@/components/landing/Bottleneck";
import { Collapse } from "@/components/landing/Collapse";
import { PainList } from "@/components/landing/PainList";
import { Comparison } from "@/components/landing/Comparison";
import { UseCases } from "@/components/landing/UseCases";
import { AutoHandling } from "@/components/landing/AutoHandling";
import { CinematicCli } from "@/components/landing/CinematicCli";
import { AiBuilders } from "@/components/landing/AiBuilders";
import { Faq } from "@/components/landing/Faq";
import { ClosingCta } from "@/components/landing/ClosingCta";
import { Footer } from "@/components/landing/Footer";

export const metadata: Metadata = {
  title: "Publy — Publish software, not infrastructure",
  description:
    "AI made building easy. Shipping is still a cloud degree. Join Publy — turn a folder into a live URL. No Docker, DNS, or Kubernetes.",
  openGraph: {
    title: "Publy — Publish software, not infrastructure",
    description:
      "AI made building easy. Create an account to publish small software without touching infrastructure.",
    url: "/",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Publy — Publish software, not infrastructure",
    description:
      "Publish small software without Docker, cloud config, or Kubernetes.",
  },
};

/** Marketing homepage — login and signup stay on /login and /signup. */
export default function HomePage() {
  return (
    <div className="relative min-h-screen">
      <Navbar />
      <main>
        <Hero />
        <Bottleneck />
        <Collapse />
        <PainList />
        <Comparison />
        <UseCases />
        <AutoHandling />
        <CinematicCli />
        <AiBuilders />
        <Faq />
        <ClosingCta />
      </main>
      <Footer />
    </div>
  );
}
