import { request as pwRequest } from "@playwright/test";
import { Redis } from "ioredis";

const API = "http://localhost:4000";
const V1 = "/api/v1";

// Test users: register if missing, then force-complete onboarding so the
// 18+/preference gates don't redirect them away from the call flows.
const USERS = [
  { email: "mike@promeethub.dev", password: "demo1234", username: "mike", displayName: "Mike", alias: "mike", gender: "MALE", interestedIn: ["FEMALE"], dob: "1995-01-01" },
  { email: "nina@promeethub.dev", password: "demo1234", username: "nina", displayName: "Nina", alias: "nina", gender: "FEMALE", interestedIn: ["MALE"], dob: "1996-02-02" },
  { email: "alice@promeethub.dev", password: "demo1234", username: "alice", displayName: "Alice", alias: "alice", gender: "MALE", interestedIn: ["FEMALE"], dob: "1994-03-03" },
  { email: "dave@promeethub.dev", password: "demo1234", username: "dave", displayName: "Dave", alias: "dave", gender: "FEMALE", interestedIn: ["MALE"], dob: "1997-04-04" },
] as const;

async function ensureUser(u: (typeof USERS)[number]) {
  const ctx = await pwRequest.newContext({ baseURL: API });
  try {
    // Register (409 = already exists → login instead)
    let res = await ctx.post(`${V1}/auth/register`, {
      data: {
        email: u.email,
        password: u.password,
        displayName: u.displayName,
        username: u.username,
        dateOfBirth: u.dob,
        acceptTerms: true,
      },
    });
    if (!res.ok()) {
      res = await ctx.post(`${V1}/auth/login`, { data: { email: u.email, password: u.password } });
    }
    if (!res.ok()) {
      console.warn(`[e2e setup] auth failed for ${u.email}: ${res.status()}`);
      return;
    }
    const ob = await ctx.post(`${V1}/auth/onboarding`, {
      data: { alias: u.alias, gender: u.gender, interestedIn: u.interestedIn, age: 30 },
    });
    if (!ob.ok()) console.warn(`[e2e setup] onboarding failed for ${u.email}: ${ob.status()} ${await ob.text()}`);
  } finally {
    await ctx.dispose();
  }
}

export default async function globalSetup() {
  for (const u of USERS) await ensureUser(u);

  // Flush the social matching queue so leftover sessions can't steal matches
  const redis = new Redis(process.env.REDIS_URL ?? "redis://localhost:6379", {
    maxRetriesPerRequest: 2,
    lazyConnect: true,
  });
  try {
    await redis.connect();
    const keys = await redis.keys("matchmeta:*");
    if (keys.length) await redis.del(...keys);
    await redis.del("matching:queue", "matching:lock");
  } catch {
    // Redis unreachable — tests will fail on their own; don't mask it here
  } finally {
    redis.disconnect();
  }
}
