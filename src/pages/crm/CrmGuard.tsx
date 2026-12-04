import { createContext, useContext, useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { ShieldAlert } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { fetchMyAccess, type CrmAccess } from "@/lib/crm/api";
import { Button } from "@/components/ui/button";
import PulseLogo from "./PulseLogo";

const CrmAccessContext = createContext<CrmAccess | null>(null);

export function useCrmAccess(): CrmAccess {
  const ctx = useContext(CrmAccessContext);
  if (!ctx) throw new Error("useCrmAccess must be used inside CrmGuard");
  return ctx;
}

/**
 * Pulse has no public surface. Two gates, in order:
 *  1. A Supabase Auth session (else: the Pulse login page).
 *  2. A row in crm.access naming this user (else: a plain not-approved
 *     notice; RLS returns nothing to unapproved users regardless).
 */
export default function CrmGuard({ children }: { children: React.ReactNode }) {
  const { user, loading, signOut } = useAuth();
  const [access, setAccess] = useState<CrmAccess | null>(null);
  // True only once the access check for the CURRENT user has settled.
  // The not-approved notice may render only off this flag: an earlier
  // version cleared its "checking" flag when the auth state first
  // resolved with no user, so a signed-in approved user briefly saw
  // the denial while their access row was still loading (the Dec 3
  // walkthrough's false "Not approved" flash).
  const [accessChecked, setAccessChecked] = useState(false);

  // While the guard itself is on screen (checking, signed out, or not
  // approved) the tab reads plainly as Pulse; CrmLayout sets the
  // per-route title once the workspace opens.
  useEffect(() => {
    document.title = "Pulse";
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (!user) {
      setAccess(null);
      setAccessChecked(false);
      return;
    }
    setAccessChecked(false);
    fetchMyAccess()
      .then((row) => {
        if (!cancelled) {
          setAccess(row);
          setAccessChecked(true);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setAccess(null);
          setAccessChecked(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [user]);

  if (loading || (user && !accessChecked)) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center space-y-3">
          <PulseLogo mode="loading" className="h-16 w-16 mx-auto" />
          <p className="text-sm text-muted-foreground">Checking Pulse access…</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/crm/login" replace />;
  }

  if (!access) {
    return (
      <div className="min-h-screen flex items-center justify-center px-4">
        <div className="max-w-sm text-center space-y-4">
          <ShieldAlert className="h-10 w-10 text-destructive mx-auto" />
          <h1 className="font-heading text-xl font-semibold">Not approved for Pulse access</h1>
          <p className="text-sm text-muted-foreground">
            This account is signed in, but it is not on the Pulse access list.
            The record stays closed until an operator adds this account.
          </p>
          <Button variant="outline" onClick={() => signOut()}>
            Sign out
          </Button>
        </div>
      </div>
    );
  }

  return <CrmAccessContext.Provider value={access}>{children}</CrmAccessContext.Provider>;
}
