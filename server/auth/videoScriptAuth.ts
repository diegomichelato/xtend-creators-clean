import { createHmac, timingSafeEqual } from "node:crypto";
import type { Request, Response, NextFunction } from "express";
import { eq } from "drizzle-orm";
import { users } from "@shared/schema";
import { db } from "../db";

const COOKIE_NAME = "xtend_auth";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;

type SessionPayload = {
  userId: number;
  expiresAt: number;
};

export type AuthenticatedRequest = Request & {
  authenticatedUserId?: number;
};

function sign(payload: string, passwordHash: string): string {
  return createHmac("sha256", passwordHash).update(payload).digest("hex");
}

export function setAuthCookie(res: Response, user: { id: number; password: string }): void {
  const payload = Buffer.from(JSON.stringify({
    userId: user.id,
    expiresAt: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS,
  } satisfies SessionPayload)).toString("base64url");
  const token = `${payload}.${sign(payload, user.password)}`;
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";

  res.append(
    "Set-Cookie",
    `${COOKIE_NAME}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_TTL_SECONDS}${secure}`,
  );
}

export function clearAuthCookie(res: Response): void {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  res.append("Set-Cookie", `${COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secure}`);
}

function readCookie(req: Request, name: string): string | undefined {
  const cookies = req.headers.cookie?.split(";") ?? [];
  for (const cookie of cookies) {
    const separator = cookie.indexOf("=");
    if (separator < 0) continue;
    if (cookie.slice(0, separator).trim() === name) {
      return cookie.slice(separator + 1).trim();
    }
  }
  return undefined;
}

export async function requireVideoScriptAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const token = readCookie(req, COOKIE_NAME);
  const separator = token?.lastIndexOf(".");
  if (!token || separator === undefined || separator < 1) {
    res.status(401).json({ message: "Authentication required" });
    return;
  }

  try {
    const payloadPart = token.slice(0, separator);
    const signature = token.slice(separator + 1);
    const payload = JSON.parse(Buffer.from(payloadPart, "base64url").toString("utf8")) as SessionPayload;
    if (
      !Number.isInteger(payload.userId) ||
      !Number.isInteger(payload.expiresAt) ||
      payload.expiresAt <= Math.floor(Date.now() / 1000) ||
      !/^[a-f0-9]{64}$/i.test(signature)
    ) {
      res.status(401).json({ message: "Authentication required" });
      return;
    }

    const [user] = await db.select({ id: users.id, password: users.password })
      .from(users)
      .where(eq(users.id, payload.userId))
      .limit(1);

    if (!user) {
      res.status(401).json({ message: "Authentication required" });
      return;
    }

    const expectedSignature = sign(payloadPart, user.password);
    const suppliedBytes = Buffer.from(signature, "hex");
    const expectedBytes = Buffer.from(expectedSignature, "hex");
    if (suppliedBytes.length !== expectedBytes.length || !timingSafeEqual(suppliedBytes, expectedBytes)) {
      res.status(401).json({ message: "Authentication required" });
      return;
    }

    req.authenticatedUserId = user.id;
    next();
  } catch {
    res.status(401).json({ message: "Authentication required" });
  }
}
