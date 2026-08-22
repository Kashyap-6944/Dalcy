import { redirect } from "next/navigation";

type PageProps = {
  params: Promise<{ slug: string }>;
};

/**
 * Legacy landing path — canonical Share Page lives at /p/<slug>.
 */
export default async function LegacyShareRedirect({ params }: PageProps) {
  const { slug: raw } = await params;
  const slug = decodeURIComponent(raw ?? "").toLowerCase();
  redirect(slug ? `/p/${encodeURIComponent(slug)}` : "/");
}
