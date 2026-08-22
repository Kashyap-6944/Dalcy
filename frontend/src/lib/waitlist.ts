/** Publy early access Google Form (Send → Copy link). Override with NEXT_PUBLIC_GOOGLE_FORM_URL. */
export const WAITLIST_GOOGLE_FORM_URL =
  process.env.NEXT_PUBLIC_GOOGLE_FORM_URL ||
  "https://docs.google.com/forms/d/e/1FAIpQLSdG2G13IoXpxJZLEDw--Eno6JApg7Ypdy0ypS3aHrNqUIMmfQ/viewform";

export function waitlistFormHref(): string {
  return WAITLIST_GOOGLE_FORM_URL;
}
