/**
 * Dossier token tests (Sprint Item P2-1): the token format mirrors the
 * Garage share link (43-char base64url from 32 random bytes) and only its
 * SHA-256 hash is stored server-side.
 */
import { describe, expect, it } from "vitest";
import {
  generateDossierToken,
  hashDossierToken,
} from "@/lib/dossierShare";

describe("dossier tokens", () => {
  it("generates 43-char base64url tokens", () => {
    const token = generateDossierToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("generates distinct tokens", () => {
    expect(generateDossierToken()).not.toBe(generateDossierToken());
  });

  it("hashes deterministically to a 64-char lowercase hex SHA-256", async () => {
    const token = generateDossierToken();
    const a = await hashDossierToken(token);
    const b = await hashDossierToken(token);
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
  });

  it("hashes different tokens differently", async () => {
    const a = await hashDossierToken(generateDossierToken());
    const b = await hashDossierToken(generateDossierToken());
    expect(a).not.toBe(b);
  });
});
