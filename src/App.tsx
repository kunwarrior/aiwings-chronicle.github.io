import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ThemeProvider } from "@/lib/theme";
import { BrandingApplier } from "@/components/BrandingApplier";
import { MagneticCursor } from "@/components/MagneticCursor";
import { MaintenanceGuard } from "@/components/MaintenanceGuard";
import Index from "./pages/Index.tsx";
import Admin from "./pages/Admin.tsx";
import EventDetail from "./pages/EventDetail.tsx";
import ResetPassword from "./pages/ResetPassword.tsx";
import NotFound from "./pages/NotFound.tsx";
import VerifyCertificate from "./pages/VerifyCertificate.tsx";

const queryClient = new QueryClient();

const App = () => (
  <QueryClientProvider client={queryClient}>
    <ThemeProvider>
      <BrandingApplier />
      <MagneticCursor />
      <TooltipProvider>
        <Toaster />
        <Sonner />
        <BrowserRouter>
          <Routes>
            <Route element={<MaintenanceGuard />}>
              <Route path="/" element={<Index />} />
              <Route path="/event/:id" element={<EventDetail />} />
            </Route>
            <Route path="/admin" element={<Admin />} />
            <Route path="/reset-password" element={<ResetPassword />} />
            <Route path="/verify" element={<VerifyCertificate />} />
            <Route path="/verify/:certId" element={<VerifyCertificate />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </BrowserRouter>
      </TooltipProvider>
    </ThemeProvider>
  </QueryClientProvider>
);

export default App;
