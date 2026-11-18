"use client";

import { jwtClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

export const authClient = createAuthClient({
  baseURL:
    typeof window !== "undefined"
      ? window.location.origin
      : process.env.NEXT_PUBLIC_BETTER_AUTH_URL || "http://localhost:3000",
  plugins: [jwtClient()],
});

export async function getApiBearerToken(): Promise<string | null> {
  const { data, error } = await authClient.token();
  if (error || !data?.token) {
    return null;
  }
  return data.token;
}
