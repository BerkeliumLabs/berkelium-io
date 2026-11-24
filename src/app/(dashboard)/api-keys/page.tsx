import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { ApiKeysClient } from "@/components/api-keys/api-keys-client";

export default async function ApiKeysPage() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    redirect("/login?callbackUrl=%2Fapi-keys");
  }

  return <ApiKeysClient />;
}
