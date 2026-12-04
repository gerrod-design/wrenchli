import { useEffect, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { fetchMyAccess } from "@/lib/crm/api";
import PulseLogo from "./PulseLogo";
import { usePageTitle } from "./usePageTitle";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/**
 * Pulse sign-in. Supabase Auth only; there is no public Pulse route and no
 * sign-up here. Accounts are created by an operator, then approved by a
 * row in crm.access.
 */
export default function CrmLogin() {
  usePageTitle("Pulse — Sign in");
  const { user, loading, signIn } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    fetchMyAccess()
      .then((row) => {
        if (!cancelled && row) navigate("/crm", { replace: true });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [user, navigate]);

  if (loading) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-secondary">
        <Loader2 className="h-8 w-8 animate-spin text-accent" />
      </main>
    );
  }

  if (user) {
    // Signed in but not (yet) confirmed on the access list: the guard
    // renders the not-approved notice.
    return <Navigate to="/crm" replace />;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    const { error: err } = await signIn(email, password);
    if (err) setError(err || "Sign-in failed. Check the email and password.");
    setSubmitting(false);
  };

  return (
    <main className="min-h-screen flex items-center justify-center bg-secondary px-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-sm bg-background border rounded-xl p-6 space-y-4 shadow-sm"
      >
        <div className="text-center space-y-1">
          <PulseLogo mode="still" className="h-14 w-14 mx-auto" />
          <h1 className="font-heading text-xl font-semibold">Pulse</h1>
          <p className="text-sm text-muted-foreground">Wrenchli&apos;s partner record. Approved accounts only.</p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="crm-email">Email</Label>
          <Input
            id="crm-email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="crm-password">Password</Label>
          <Input
            id="crm-password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </div>
        {error && <p className="text-sm text-destructive">{error}</p>}
        <Button type="submit" className="w-full" disabled={submitting}>
          {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : "Sign in"}
        </Button>
      </form>
    </main>
  );
}
