import { redirect } from "next/navigation";

/** Legacy marketing URL — landing now lives on the homepage. */
export default function ProductRedirectPage() {
  redirect("/");
}
