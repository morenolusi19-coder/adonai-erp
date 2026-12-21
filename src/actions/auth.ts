"use server";
import { AuthError } from "next-auth";
import { redirect } from "next/navigation";
import { signIn, signOut } from "@/auth";

export async function login(fd: FormData) {
  try {
    await signIn("credentials", {
      email: String(fd.get("email") ?? ""), password: String(fd.get("password") ?? ""), redirect: false,
    });
  } catch (e) {
    if (e instanceof AuthError) redirect("/login?error=1");
    throw e;
  }
  redirect("/dashboard");
}

export async function logout() {
  await signOut({ redirectTo: "/login" });
}
