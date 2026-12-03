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
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    let cancelled = false;
    if (!user) {
      setChecking(false);
      return;
    }
    fetchMyAccess()
      .then((row) => {
        if (!cancelled) {
          setAccess(row);
          setChecking(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setAccess(null);
          setChecking(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [user]);

  if (loading || checking) {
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
