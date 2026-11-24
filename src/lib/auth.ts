import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { jwt } from "better-auth/plugins";
import { db, dbProvider, schema } from "@/db";
import { assertSafeProductionSecrets } from "@/lib/security-checks";

assertSafeProductionSecrets();

const baseUrl = process.env.BETTER_AUTH_URL || "http://localhost:3000";

export const auth = betterAuth({
  baseURL: baseUrl,
  secret:
    process.env.BETTER_AUTH_SECRET ||
    "berkelium-dev-secret-change-in-production-min-32-chars",
  database: drizzleAdapter(db, {
    provider: dbProvider,
    schema,
  }),
  emailAndPassword: {
    enabled: true,
    disableSignUp: true,
    minPasswordLength: 8,
  },
  user: {
    additionalFields: {
      role: {
        type: "string",
        required: false,
        defaultValue: "developer",
        input: false,
      },
    },
  },
  plugins: [
    jwt({
      jwt: {
        issuer: baseUrl,
        audience: "berkelium-api",
        expirationTime: "15m",
        definePayload: ({ user }) => ({
          id: user.id,
          email: user.email,
          name: user.name,
          role: (user as { role?: string }).role ?? "developer",
        }),
      },
    }),
    nextCookies(),
  ],
});

export type Session = typeof auth.$Infer.Session;
