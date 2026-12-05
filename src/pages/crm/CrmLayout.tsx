import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { LogOut } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useCrmAccess } from "./CrmGuard";
import { usePageTitle } from "./usePageTitle";
import { Button } from "@/components/ui/button";
import PulseLogo, { markPulseIntroPlayed, pulseIntroPlayed, type PulseLogoMode } from "./PulseLogo";
import PulseVoice from "./PulseVoice";

const NAV = [
  { to: "/crm", label: "Prospecting board", end: true },
  { to: "/crm/pipeline", label: "Pipeline", end: false },
  { to: "/crm/queue", label: "Work queue", end: false },
  { to: "/crm/owed", label: "Owed list", end: false },
  { to: "/crm/brief", label: "Engagement brief", end: false },
  { to: "/crm/scorecard", label: "Valuation scorecard", end: false, ownerOnly: true },
];

/**
 * Pages report their data-loading state here so the header logo can
 * hold its faint pulse while Pulse data is in flight and go still
 * once everything has loaded.
 */
const PulseLoadingContext = createContext<(loading: boolean) => void>(() => undefined);

export function usePulseDataLoading(loading: boolean) {
  const report = useContext(PulseLoadingContext);
  useEffect(() => {
    report(loading);
    return () => report(false);
  }, [loading, report]);
}

/** Browser tab title for each Pulse route, so a /crm tab never reads
 *  as the public homepage. */
function crmRouteTitle(pathname: string): string {
  if (pathname === "/crm") return "Pulse — Board";
  if (pathname.startsWith("/crm/pipeline")) return "Pulse — Pipeline";
  if (pathname.startsWith("/crm/queue")) return "Pulse — Queue";
  if (pathname.startsWith("/crm/owed")) return "Pulse — Owed list";
  if (pathname.startsWith("/crm/brief")) return "Pulse — Brief";
  if (pathname.startsWith("/crm/scorecard")) return "Pulse — Scorecard";
  if (pathname.startsWith("/crm/shops/")) return "Pulse — Shop";
  return "Pulse";
}

export default function CrmLayout() {
  const { user, signOut } = useAuth();
  const access = useCrmAccess();
  const { pathname } = useLocation();
  usePageTitle(crmRouteTitle(pathname));
  const [dataLoading, setDataLoading] = useState(false);
  const [introDone, setIntroDone] = useState<boolean>(() => pulseIntroPlayed());

  const reportLoading = useCallback((loading: boolean) => setDataLoading(loading), []);

  const logoMode: PulseLogoMode = !introDone ? "intro" : dataLoading ? "loading" : "still";

  return (
    <div className="min-h-screen bg-secondary/40">
      <header className="border-b bg-background">
        <div className="mx-auto max-w-7xl px-4 py-3 flex items-center gap-4 flex-wrap">
          <div className="flex items-center gap-3">
            <PulseLogo
              mode={logoMode}
              onIntroComplete={() => {
                markPulseIntroPlayed();
                setIntroDone(true);
              }}
            />
            <div>
              <p className="font-heading font-semibold leading-none">Pulse</p>
              <p className="text-xs text-muted-foreground mt-1">
                {user?.email} · {access.role}
                {access.role === "viewer" ? " (read only)" : ""}
              </p>
            </div>
          </div>
          <nav className="flex items-center gap-1 ml-auto">
            {NAV.filter((item) => !("ownerOnly" in item && item.ownerOnly) || access.role === "owner").map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `px-3 py-1.5 rounded-md text-sm ${
                    isActive
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground hover:bg-secondary"
                  }`
                }
              >
                {item.label}
              </NavLink>
            ))}
            <Button variant="ghost" size="sm" onClick={() => signOut()} className="ml-2">
              <LogOut className="h-4 w-4 mr-1" /> Sign out
            </Button>
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 py-6">
        <PulseVoice />
        <PulseLoadingContext.Provider value={reportLoading}>
          <Outlet />
        </PulseLoadingContext.Provider>
      </main>
    </div>
  );
}
