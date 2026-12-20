import { useEffect } from "react";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate, useLocation } from "react-router-dom";
import { HelmetProvider, Helmet } from "react-helmet-async";
import { AnimatePresence, motion } from "framer-motion";
import { AuthProvider } from "@/contexts/AuthContext";
import { LocationProvider } from "@/contexts/LocationContext";
import { VoiceChatProvider } from "@/contexts/VoiceChatContext";
import ProtectedRoute from "@/components/ProtectedRoute";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import MobileBottomBar from "@/components/MobileBottomBar";
import BackToTop from "@/components/BackToTop";
import ChatBot from "@/components/ChatBot";
import ScrollToTop from "@/components/ScrollToTop";
import PageViewTracker from "@/components/PageViewTracker";

import CookieConsent from "@/components/CookieConsent";
// Index page replaced by DesignPreview promotion
import Home from "./pages/Home";
import Owners from "./pages/Owners";
import Shops from "./pages/Shops";
import ForCarOwners from "./pages/ForCarOwners";
import ForShops from "./pages/ForShops";
import ForShopsTalk from "./pages/ForShopsTalk";
import ForDealers from "./pages/ForDealers";
import VehicleInsights from "./pages/VehicleInsights";
import About from "./pages/About";
import PartnersJourney from "./pages/PartnersJourney";
import FAQ from "./pages/FAQ";
import Contact from "./pages/Contact";
import Ces from "./pages/Ces";
import NotFound from "./pages/NotFound";
import Garage from "./pages/Garage";
import VehicleRecord from "./pages/VehicleRecord";
import ConnectedCarCallback from "./pages/ConnectedCarCallback";
import VehicleBaseline from "./pages/VehicleBaseline";
import Investors from "./pages/Investors";
import AdminLogin from "./pages/AdminLogin";
import { isDevelopersDoor } from "@/lib/doorHost";
import ShopLogin from "./pages/ShopLogin";
import ShopPortal from "./pages/ShopPortal";
import AdminDashboard from "./pages/AdminDashboard";
import AdminAudit from "./pages/AdminAudit";
import AdminDigestSpec from "./pages/AdminDigestSpec";
import FinancingSimulation from "./pages/FinancingSimulation";
import NotificationSettings from "./pages/NotificationSettings";
import Developers from "./pages/Developers";
import CustomGPTGuide from "./pages/CustomGPTGuide";
import McpPriceCheckTool from "./pages/McpPriceCheckTool";
import McpCodeLookupTool from "./pages/McpCodeLookupTool";
import McpKeys from "./pages/McpKeys";
import FindShops from "./pages/FindShops";
import Nominate from "./pages/Nominate";
import DamageDiagnosis from "./pages/DamageDiagnosis";
import GlassesDisplay from "./pages/GlassesDisplay";
import CrmGuard from "./pages/crm/CrmGuard";
import CrmLayout from "./pages/crm/CrmLayout";
import CrmLogin from "./pages/crm/CrmLogin";
import CrmBoard from "./pages/crm/CrmBoard";
import CrmPipeline from "./pages/crm/CrmPipeline";
import CrmOwed from "./pages/crm/CrmOwed";
import WorkQueue from "./pages/crm/WorkQueue";
import ValuationScorecard from "./pages/crm/ValuationScorecard";
import CrmShop from "./pages/crm/CrmShop";
import EngagementBrief from "./pages/crm/EngagementBrief";
import Privacy from "./pages/Privacy";
import Terms from "./pages/Terms";
import Accessibility from "./pages/Accessibility";
import FinancingOptions from "./pages/FinancingOptions";
import Financing from "./pages/Financing";
// MI Affordable Loan pages disabled per Financial Services 7-Gate Protocol
// (no financing copy live until all gates close). Routes redirect to /financing-options.
import DIYTutorials from "./pages/DIYTutorials";
import DIYTutorialDetail from "./pages/DIYTutorialDetail";
import ResetPassword from "./pages/ResetPassword";
import RepairGuide, { RepairGuidesIndex } from "./pages/RepairGuide";
import ReferralPackage from "./pages/ReferralPackage";
import SharedGarage from "./pages/SharedGarage";
import SharedDossier from "./pages/SharedDossier";
import FindNearbyShops from "./pages/FindNearbyShops";
import DesignPreview from "./pages/DesignPreview";
import ForShopsPreview from "./pages/ForShopsPreview";
import ShopOnboardingPreview from "./pages/ShopOnboardingPreview";
import Blog from "./pages/Blog";
import BlogPost from "./pages/BlogPost";
import WarrantyGuide from "./pages/WarrantyGuide";
import Subprocessors from "./pages/Subprocessors";
import VerifiedScore from "./pages/VerifiedScore";
const queryClient = new QueryClient();

function AnimatedRoutes() {
  const location = useLocation();
  const isAdmin =
    location.pathname.startsWith("/admin") ||
    location.pathname.startsWith("/reset-password");
  const isShop =
    location.pathname.startsWith("/shop-login") ||
    location.pathname.startsWith("/shop-portal");
  const isGlasses = location.pathname.startsWith("/glasses");
  const isCrm = location.pathname.startsWith("/crm");
  const isDesignPreview = location.pathname === "/" || location.pathname.startsWith("/design-preview/");

  if (isAdmin || isShop || isGlasses || isCrm) {
    return (
      <Routes location={location}>
        <Route path="/glasses" element={<GlassesDisplay />} />
        <Route path="/admin/login" element={<AdminLogin />} />
        <Route path="/admin" element={<ProtectedRoute><AdminDashboard /></ProtectedRoute>} />
        <Route path="/admin/audit" element={<ProtectedRoute><AdminAudit /></ProtectedRoute>} />
        <Route path="/admin/digest-spec" element={<ProtectedRoute><AdminDigestSpec /></ProtectedRoute>} />
        <Route path="/admin/financing-simulation" element={<ProtectedRoute><FinancingSimulation /></ProtectedRoute>} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/shop-login" element={<ShopLogin />} />
        <Route path="/shop-portal" element={<ShopPortal />} />
        {/* Pulse (the Wrenchli CRM): authenticated-only, no public routes. Every page
            sits behind CrmGuard (session + crm.access row); RLS enforces
            the same boundary at the data layer. These routes must live in
            THIS block: AnimatedRoutes returns it for every /crm path, so
            the copies that sat in the public block below were unreachable
            and /crm rendered an empty shell (found Dec 3, 2026, during
            the Engagement Brief ship's browser proof). */}
        <Route path="/crm/login" element={<CrmLogin />} />
        <Route
          path="/crm"
          element={
            <CrmGuard>
              <CrmLayout />
            </CrmGuard>
          }
        >
          <Route index element={<CrmBoard />} />
          <Route path="pipeline" element={<CrmPipeline />} />
          <Route path="queue" element={<WorkQueue />} />
          <Route path="owed" element={<CrmOwed />} />
          <Route path="brief" element={<EngagementBrief />} />
          <Route path="scorecard" element={<ValuationScorecard />} />
          <Route path="shops/:id" element={<CrmShop />} />
        </Route>
      </Routes>
    );
  }

  return (
    <AnimatePresence mode="wait">
      <motion.div
        key={location.pathname}
        initial={{ opacity: 0.95, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0.95 }}
        transition={{ duration: 0.2, ease: "easeOut" }}
      >
        <Routes location={location}>
          {/* Developer door (segmentation Phase 1, 2026-11-19): on
              developers.wrenchli.net the root is the Developers page
              at its door-relative URL; everywhere else the root is
              the homepage, exactly as before. */}
          <Route path="/" element={isDevelopersDoor() ? <Developers /> : <DesignPreview />} />
          <Route path="/home" element={<Home />} />
          <Route path="/owners" element={<Owners />} />
          <Route path="/shops" element={<Shops />} />
          <Route path="/for-car-owners" element={<ForCarOwners />} />
          <Route path="/for-shops" element={<ForShops />} />
          <Route path="/for-shops/talk" element={<ForShopsTalk />} />
          <Route path="/for-dealers" element={<ForDealers />} />
          <Route path="/vehicle-insights" element={<VehicleInsights />} />
          <Route path="/about" element={<About />} />
          <Route path="/faq" element={<FAQ />} />
          <Route path="/contact" element={<Contact />} />
          <Route path="/ces" element={<Ces />} />
          <Route path="/garage" element={<Garage />} />
          <Route path="/garage/vehicles/:vehicleId" element={<VehicleRecord />} />
          <Route path="/garage/vehicles/:vehicleId/baseline" element={<VehicleBaseline />} />
          <Route path="/garage/connect/callback" element={<ConnectedCarCallback />} />
          <Route path="/partners/journey" element={<PartnersJourney />} />
          <Route path="/investors" element={<Investors />} />
          {/* Paused 2026-09-17: shop quote requests imply partner shops that don't exist — not offered */}
          <Route path="/get-quote" element={<PreserveNavigate to="/#quote" />} />
          <Route path="/settings/notifications" element={<NotificationSettings />} />
          <Route path="/developers" element={<Developers />} />
          <Route path="/developers/gpt-actions" element={<CustomGPTGuide />} />
          <Route path="/developers/price-check" element={<McpPriceCheckTool />} />
          <Route path="/developers/code-lookup" element={<McpCodeLookupTool />} />
          {/* The human one-sitting key page. The path is shared with
              the mcp-keys edge function: vercel.json sends browser
              navigations (Accept: text/html) to this app and every
              other request to the function, mirroring the function's
              own content negotiation. */}
          <Route path="/mcp-keys" element={<McpKeys />} />
          {isDevelopersDoor() && (
            <>
              <Route path="/gpt-actions" element={<CustomGPTGuide />} />
              <Route path="/price-check" element={<McpPriceCheckTool />} />
              <Route path="/code-lookup" element={<McpCodeLookupTool />} />
            </>
          )}
          {/* Retired 2026-10-18 (audit R-19): the Michigan-only paid pilot page contradicted the live national free referral pilot — one offer only, at /for-shops */}
          <Route path="/pilot" element={<PreserveNavigate to="/for-shops" />} />
          <Route path="/find-shops" element={<FindShops />} />
          <Route path="/nominate" element={<Nominate />} />
          <Route path="/damage-assessment" element={<DamageDiagnosis />} />
          <Route path="/damage-diagnosis" element={<PreserveNavigate to="/damage-assessment" />} />
          <Route path="/privacy" element={<Privacy />} />
          <Route path="/terms" element={<Terms />} />
          <Route path="/accessibility" element={<Accessibility />} />
          <Route path="/financing-options" element={<FinancingOptions />} />
          <Route path="/financing" element={<Financing />} />
          <Route path="/mi-affordable-loan" element={<PreserveNavigate to="/financing-options" />} />
          <Route path="/mi-loan-eligibility" element={<PreserveNavigate to="/financing-options" />} />
          <Route path="/mi-loan-application" element={<PreserveNavigate to="/financing-options" />} />
          <Route path="/mi-loan/approved" element={<PreserveNavigate to="/financing-options" />} />
          <Route path="/mi-loan/denied" element={<PreserveNavigate to="/financing-options" />} />
          <Route path="/diy" element={<DIYTutorials />} />
          <Route path="/diy/:slug" element={<DIYTutorialDetail />} />
          <Route path="/repairs" element={<RepairGuidesIndex />} />
          <Route path="/repairs/:slug" element={<RepairGuide />} />
          <Route path="/referral/:token" element={<ReferralPackage />} />
          <Route path="/share/garage/:token" element={<SharedGarage />} />
          <Route path="/share/dossier/:token" element={<SharedDossier />} />
          <Route path="/find-nearby-shops" element={<FindNearbyShops />} />
          {/* Paused 2026-09-17: experimental agent booking flow with shop selection — not offered */}
          <Route path="/agent-diagnosis" element={<PreserveNavigate to="/" />} />
          {/* Shop track: onboarding still routes to /for-shops; shop sign-in and the shop portal went live with the v1 shop-account slice (2026-11-17) and are routed in the standalone block above. */}
          <Route path="/for-shops/onboarding" element={<PreserveNavigate to="/for-shops" />} />
          <Route path="/blog" element={<Blog />} />
          <Route path="/blog/:slug" element={<BlogPost />} />
          <Route path="/warranty-guide" element={<WarrantyGuide />} />
          <Route path="/subprocessors" element={<Subprocessors />} />
          <Route path="/verified-score" element={<VerifiedScore />} />
          <Route path="/diagnose" element={<PreserveNavigate to="/" />} />
          <Route path="/design-preview" element={<PreserveNavigate to="/" />} />
          <Route path="/design-preview/for-shops" element={<ForShopsPreview />} />
          <Route path="/design-preview/for-shops/onboarding" element={<ShopOnboardingPreview />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </motion.div>
    </AnimatePresence>
  );
}

const DEFAULT_DESCRIPTION =
  "Describe your car symptom in plain English — get a free instant assessment of likely causes, cost ranges, and exactly what to ask your shop. Free, no account required.";

// Site-wide default description metas. Page-level <SEO> overrides these
// (react-helmet-async dedupes to a single tag), so every route carries
// exactly one description — the static shell tags that used to duplicate
// the page-injected ones were removed from index.html.
function DefaultMeta() {
  return (
    <Helmet>
      <meta name="description" content={DEFAULT_DESCRIPTION} />
      <meta property="og:description" content={DEFAULT_DESCRIPTION} />
      <meta name="twitter:description" content={DEFAULT_DESCRIPTION} />
    </Helmet>
  );
}

/** Redirect that preserves the incoming query string and hash (audit R-65). */
function PreserveNavigate({ to }: { to: string }) {
  const location = useLocation();
  const [path, existingHash] = to.split("#");
  const hash = existingHash ? `#${existingHash}` : location.hash;
  return <Navigate to={`${path}${location.search}${hash}`} replace />;
}

export function AppLayout({ ssr = false }: { ssr?: boolean }) {
  const location = useLocation();
  const isAdmin =
    location.pathname.startsWith("/admin") ||
    location.pathname.startsWith("/reset-password");
  const isShop =
    location.pathname.startsWith("/shop-login") ||
    location.pathname.startsWith("/shop-portal");
  const isGlasses = location.pathname.startsWith("/glasses");
  // On the developer door the root is the Developers page, which
  // carries the standard chrome like its www page; it is not the
  // design-preview homepage (segmentation Phase 1, 2026-11-19).
  const isDesignPreview =
    !isDevelopersDoor() &&
    (location.pathname === "/" || location.pathname.startsWith("/design-preview/"));
  const hideChrome = isAdmin || isShop || isGlasses || isDesignPreview;

  useEffect(() => {
    import("@/lib/analytics").then(({ trackPagePerformance }) => {
      trackPagePerformance();
    });
  }, []);

  return (
    <>
      <DefaultMeta />
      <ScrollToTop />
      <PageViewTracker />
      {!hideChrome && <Navbar />}
      <AnimatedRoutes />
      {!hideChrome && <Footer />}
      {/* Interactive-only chrome is skipped in the server prerender: it has
          no readable content and several pieces read browser storage at
          render time. The client app mounts all of it as before. */}
      {!hideChrome && !ssr && <MobileBottomBar />}
      {!hideChrome && !ssr && <BackToTop />}
      {!isAdmin && !isShop && !isGlasses && !ssr && location.pathname !== "/for-shops" && location.pathname !== "/for-shops/talk" && <ChatBot />}
      {!hideChrome && !ssr && <CookieConsent />}
    </>
  );
}

const App = () => (
  <HelmetProvider>
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <AuthProvider>
          <LocationProvider>
            <VoiceChatProvider>
              <Toaster />
              <Sonner />
              <BrowserRouter>
                <AppLayout />
              </BrowserRouter>
            </VoiceChatProvider>
          </LocationProvider>
        </AuthProvider>
      </TooltipProvider>
    </QueryClientProvider>
  </HelmetProvider>
);

export default App;
