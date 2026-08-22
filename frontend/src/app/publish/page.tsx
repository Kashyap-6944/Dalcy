import { redirect } from "next/navigation";

/** Legacy /publish route — Magic Upload now lives on the homepage. */
export default function PublishRedirectPage() {
  redirect("/");
}
