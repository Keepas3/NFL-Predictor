import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createHashRouter, Navigate, RouterProvider } from "react-router";
import { Layout } from "./App";
import { DayPage } from "./pages/DayPage";
import { GamePage } from "./pages/GamePage";
import { HomePage } from "./pages/HomePage";
import { RatingsPage } from "./pages/TablesPages";
import "./styles.css";

// Hash routes (#/game/123): GitHub Pages serves one index.html and has no rewrites.
const router = createHashRouter([
  {
    element: <Layout />,
    children: [
      { index: true, element: <HomePage /> },
      { path: "games", element: <DayPage /> },
      { path: "day/:date", element: <DayPage /> },
      { path: "game/:id", element: <GamePage /> },
      // Chart pages load on demand (the charting library is most of the bundle).
      { path: "team/:abbr", lazy: () => import("./pages/TeamPage").then((m) => ({ Component: m.TeamPage })) },
      { path: "ratings", element: <RatingsPage /> },
      { path: "players", lazy: () => import("./pages/PlayersPage").then((m) => ({ Component: m.PlayersPage })) },
      { path: "player/:id", lazy: () => import("./pages/PlayerPage").then((m) => ({ Component: m.PlayerPage })) },
      // standings live on the home page now; keep old links working
      { path: "standings", element: <Navigate to="/" replace /> },
      { path: "track-record", lazy: () => import("./pages/TrackRecordPage").then((m) => ({ Component: m.TrackRecordPage })) },
      { path: "methodology", lazy: () => import("./pages/MethodologyPage").then((m) => ({ Component: m.MethodologyPage })) },
      { path: "privacy", lazy: () => import("./pages/LegalPages").then((m) => ({ Component: m.PrivacyPage })) },
      { path: "terms", lazy: () => import("./pages/LegalPages").then((m) => ({ Component: m.TermsPage })) },
      { path: "*", element: <div className="empty">Page not found.</div> },
    ],
  },
]);

const queryClient = new QueryClient({
  defaultOptions: { queries: { refetchOnWindowFocus: true } },
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
