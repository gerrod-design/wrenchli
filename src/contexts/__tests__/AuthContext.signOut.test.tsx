/**
 * S-2 note 5.1: the browser's saved recording is cleared on sign-out, both
 * through the app's own signOut and when the client reports SIGNED_OUT.
 */
import { act, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({
  listener: null as null | ((event: string, session: unknown) => void),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getSession: vi.fn(async () => ({ data: { session: null } })),
      onAuthStateChange: vi.fn((cb: (event: string, session: unknown) => void) => {
        auth.listener = cb;
        return { data: { subscription: { unsubscribe: vi.fn() } } };
      }),
    },
  },
}));

const media = vi.hoisted(() => ({ clearStashedSymptomMedia: vi.fn() }));
vi.mock("@/lib/symptomMedia", () => media);

import { AuthProvider, useAuth } from "@/contexts/AuthContext";

let signOut: (() => Promise<void>) | null = null;
function Grab() {
  signOut = useAuth().signOut;
  return null;
}

describe("sign-out clears the saved recording (S-2)", () => {
  beforeEach(() => {
    media.clearStashedSymptomMedia.mockReset();
    auth.listener = null;
    signOut = null;
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("clears it when the app signs out", async () => {
    render(
      <AuthProvider>
        <Grab />
      </AuthProvider>,
    );
    await waitFor(() => expect(signOut).not.toBeNull());
    await act(async () => {
      await signOut!();
    });
    expect(media.clearStashedSymptomMedia).toHaveBeenCalled();
  });

  it("clears it when the client reports SIGNED_OUT, not on other events", async () => {
    render(
      <AuthProvider>
        <Grab />
      </AuthProvider>,
    );
    await waitFor(() => expect(auth.listener).not.toBeNull());
    await act(async () => {
      auth.listener!("TOKEN_REFRESHED", null);
    });
    expect(media.clearStashedSymptomMedia).not.toHaveBeenCalled();
    await act(async () => {
      auth.listener!("SIGNED_OUT", null);
    });
    expect(media.clearStashedSymptomMedia).toHaveBeenCalledTimes(1);
  });
});
