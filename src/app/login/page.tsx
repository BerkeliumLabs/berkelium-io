import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { ensureSuperAdminSeeded } from "@/db/seed";
import { auth } from "@/lib/auth";
import { sanitizeCallbackUrl } from "@/lib/redirect";
import { LoginForm } from "@/components/login-form";

interface LoginPageProps {
  searchParams: Promise<{ callbackUrl?: string }>;
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  await ensureSuperAdminSeeded();
  const params = await searchParams;
  const safeCallbackUrl = sanitizeCallbackUrl(params.callbackUrl, "/");

  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (session) {
    redirect(safeCallbackUrl);
  }

  return (
    <main className="flex min-h-svh w-full items-center justify-center p-6 md:p-10">
      <div className="w-full max-w-sm">
        <LoginForm callbackUrl={safeCallbackUrl} />
      </div>
    </main>
  );
}
