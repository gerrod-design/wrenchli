import { NavLink, Outlet } from "react-router-dom";
import { LogOut } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useCrmAccess } from "./CrmGuard";
import { Button } from "@/components/ui/button";

const NAV = [
  { to: "/crm", label: "Prospecting board", end: true },
  { to: "/crm/pipeline", label: "Pipeline", end: false },
  { to: "/crm/owed", label: "Owed list", end: false },
];

export default function CrmLayout() {
  const { user, signOut } = useAuth();
  const access = useCrmAccess();

  return (
    <div className="min-h-screen bg-secondary/40">
      <header className="border-b bg-background">
        <div className="mx-auto max-w-7xl px-4 py-3 flex items-center gap-4 flex-wrap">
          <div>
            <p className="font-heading font-semibold leading-none">Pulse</p>
            <p className="text-xs text-muted-foreground mt-1">
              {user?.email} · {access.role}
              {access.role === "viewer" ? " (read only)" : ""}
            </p>
          </div>
          <nav className="flex items-center gap-1 ml-auto">
            {NAV.map((item) => (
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
        <Outlet />
      </main>
    </div>
  );
}
