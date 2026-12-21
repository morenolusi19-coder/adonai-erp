import { redirect } from "next/navigation";
import { isDatabaseInitialized } from "@/db/bootstrap";
export const dynamic = "force-dynamic";
export default async function Home() {
  redirect(await isDatabaseInitialized() ? "/login" : "/instalacion");
}
