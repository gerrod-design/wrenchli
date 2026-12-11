import { supabase } from "@/integrations/supabase/client";

/**
 * Shop dossier link creation (Sprint Item P2-1).
 *
 * A dossier link shows ONE referral package as a full dossier: the vehicle's
 * Garage record summary, the captured video frames + audio, and the
 * preliminary assessment. One link, one view, no login for the shop. Only
 * the SHA-256 hash of the token is stored (same pattern as the Garage share
 * link and the assessment handoff token).
 *
 * The dossier needs the package's Garage vehicle. It is resolved through
 * the assessment handoff that links this session to a Garage vehicle (the
 * capture-first attach guarantees one exists for signed-in owners whose
 * assessment completed through the wizard). When no vehicle resolves, no
 * dossier is created and the caller keeps the plain package link.
 */

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export function generateDossierToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return toBase64Url(bytes);
}

export async function hashDossierToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(token),
  );
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function resolveDossierVehicleId(
  userId: string,
  sessionId: string | null | undefined,
): Promise<string | null> {
  if (!sessionId) return null;
  try {
    const { data, error } = await supabase
      .from("assessment_handoffs")
      .select("user_vehicle_id")
      .eq("owner_user_id", userId)
      .eq("source_assessment_id", sessionId)
      .not("user_vehicle_id", "is", null)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error || !data) return null;
    const row = data as unknown as { user_vehicle_id: string | null };
    return row.user_vehicle_id ?? null;
  } catch {
    return null;
  }
}

/**
 * Create a dossier share for a just-created package and return its public
 * URL, or null when no Garage vehicle is linked to the package's session.
 * Best-effort by design: a failure here never fails package creation.
 */
export async function createDossierShare(args: {
  userId: string;
  packageId: string;
  sessionId?: string | null;
  origin: string;
}): Promise<string | null> {
  try {
    const vehicleId = await resolveDossierVehicleId(
      args.userId,
      args.sessionId,
    );
    if (!vehicleId) return null;

    const token = generateDossierToken();
    const tokenHash = await hashDossierToken(token);

    const { error } = await supabase
      .from("shop_dossier_shares" as any)
      .insert({
        token_hash: tokenHash,
        owner_user_id: args.userId,
        user_vehicle_id: vehicleId,
        package_id: args.packageId,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      } as any);
    if (error) {
      console.error("Dossier share insert failed:", error);
      return null;
    }
    return `${args.origin}/share/dossier/${token}`;
  } catch (err) {
    console.error("Dossier share creation failed:", err);
    return null;
  }
}
