/** Marketing copy keyed by backend plan key. Limits never live here. */
export const PLAN_POSITIONING: Record<string, string> = {
  FREE: "For trying Publy and sharing smaller projects.",
  BASIC: "For people building and sharing multiple projects.",
  PREMIUM: "For heavier projects and more frequent publishing.",
};

export function planPositioning(key: string): string {
  return PLAN_POSITIONING[key] ?? "A Publy plan for publishing your software.";
}

export function upgradeMailto(planName: string): string {
  const address =
    process.env.NEXT_PUBLIC_UPGRADE_EMAIL ?? "hello@publy.dev";
  const subject = encodeURIComponent(`Publy beta — ${planName} plan request`);
  const body = encodeURIComponent(
    `Hi Publy,\n\nI'd like to request the ${planName} plan while Publy is in beta.\n\nThanks.`,
  );
  return `mailto:${address}?subject=${subject}&body=${body}`;
}
