import React, { useState } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { Provider } from 'react-redux';
import { QueryClientProvider } from '@tanstack/react-query';
import { CartProvider } from './context/CartContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { DialogProvider } from './context/DialogContext';
import AgeVerificationModal from './components/AgeVerificationModal';
import Navbar from './components/Navbar';
import CartDrawer from './components/CartDrawer';
import Footer from './components/Footer';
import AppSidebar from './layout/AppSidebar';
import AppHeader from './layout/AppHeader';
import MobileBottomNav from './layout/MobileBottomNav';
import MobileHome from './pages/MobileHome';
import Home from './pages/Home';
import Shop from './pages/Shop';
import ProductDetail from './pages/ProductDetail';
import Login from './pages/Login';
import MasterSetting from './pages/MasterSetting';
import BroadcastDashboard from './pages/BroadcastDashboard';
import ProfilePage from './pages/ProfilePage';

import ChecklistDashboard from './systems/checklist/App';
import checklistStore from './systems/checklist/redux/store';
import checklistQueryClient from './systems/checklist/queryClient';
import HrApp from './systems/hr/App';
import InventoryApp from './systems/inventory/App';
import PettyCashApp from './systems/petty-cash/App';
import PurchaseApp from './systems/purchase/App';
import BusinessOverviewApp from './systems/business-overview/App';
import StockBalanceDashboard from './systems/business-overview/pages/StockBalanceDashboard';
import StockBalance from './systems/business-overview/pages/StockBalance';
import ValuationReport from './systems/business-overview/pages/ValuationReport';
import CurrentStock from './systems/business-overview/pages/CurrentStock';
import NotSoldStock from './systems/business-overview/pages/NotSoldStock';
import ReqStockReport from './systems/business-overview/pages/ReqStockReport';
import BioOrderDashboard from './systems/business-overview/pages/BioOrderDashboard';
import StockReport from './systems/business-overview/pages/StockReport';
import StockReport2 from './systems/business-overview/pages/StockReport2';
import PublicRegister from './systems/hr/pages/PublicRegister';
import VendorConfirmation from './systems/purchase/pages/VendorConfirmation';
import TransporterConfirmation from './systems/purchase/pages/TransporterConfirmation';
import ReceiverConfirmation from './systems/purchase/pages/ReceiverConfirmation';
import VendorPortal from './systems/purchase/pages/VendorPortal';
import TransporterPortal from './systems/purchase/pages/TransporterPortal';
import ReceiverPortal from './systems/purchase/pages/ReceiverPortal';
import FeedbackPortal from './systems/business-overview/pages/FeedbackPortal';
import PublicTraderInvoiceForm from './systems/business-overview/pages/PublicTraderInvoiceForm';

import { getVisibleSystems, getActiveSystem, systems } from './layout/systemsConfig';
import { isUserSuperadmin } from './utils/permissionUtils';

// Wraps a merged system's routes: requires a logged-in user and renders
// the top navigation header and system sub-sidebar alongside content.
const ConsoleRoute = ({ children, systemId }) => {
  const { user } = useAuth() || {};
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const location = useLocation();

  if (!user) return <Navigate to="/login" replace />;

  // Centralized apex authority check for Superadmin
  const isSuperadmin = isUserSuperadmin(user);

  const isProfileRoute = location.pathname.startsWith('/systems/profile') || location.pathname.startsWith('/training');
  const activeSys = getActiveSystem(systems, location.pathname);
  const targetSysId = isProfileRoute ? null : (systemId || activeSys?.id);

  if (targetSysId && !isSuperadmin) {
    const visibleSystems = getVisibleSystems(user);
    const isAllowed = visibleSystems.some((s) => s.id === targetSysId);
    if (!isAllowed) {
      // Direct unauthorized URL access: redirect to user's first allowed system or profile
      const fallbackRoute =
        visibleSystems[0]?.subtabs?.find((st) => st.to && st.type !== 'header')?.to ||
        '/systems/profile';
      if (fallbackRoute !== location.pathname) {
        return <Navigate to={fallbackRoute} replace />;
      }
    }
  }

  // Clone children and inject the sidebar collapse controller
  const childrenWithProps = React.Children.map(children, (child) =>
    React.isValidElement(child)
      ? React.cloneElement(child, { onCollapseSidebar: setIsSidebarCollapsed })
      : child
  );

  return (
    <div className="flex flex-col h-dvh w-full bg-gray-100 font-sans overflow-hidden">
      <AppHeader
        isMobileMenuOpen={isMobileMenuOpen}
        onToggleMobileMenu={() => setIsMobileMenuOpen((prev) => !prev)}
      />
      <div className="flex flex-1 relative min-h-0 overflow-hidden">
        <AppSidebar
          isMobileMenuOpen={isMobileMenuOpen}
          onCloseMobileMenu={() => setIsMobileMenuOpen(false)}
          externalCollapsed={isSidebarCollapsed}
          onExternalCollapse={setIsSidebarCollapsed}
        />
        <main className={`flex-1 bg-gray-100 min-w-0 min-h-0 touch-pan-y ${targetSysId === 'whatsapp' ? 'overflow-hidden flex flex-col p-0' : 'overflow-y-auto overflow-x-hidden'}`}>
          <div className={`min-w-0 max-w-full ${targetSysId === 'whatsapp' ? 'h-full flex flex-col p-0 overflow-hidden' : 'p-1.5 sm:p-3 md:p-4'}`}>
            {childrenWithProps}
          </div>
        </main>
      </div>
      <MobileBottomNav />
    </div>
  );
};

const AppLayout = () => {
  const { user } = useAuth() || {};
  const [isCartOpen, setIsCartOpen] = useState(false);
  const location = useLocation();

  const toggleCart = () => setIsCartOpen(!isCartOpen);

  const isLoginPage = location.pathname === '/login';
  const isConsolePage = location.pathname.startsWith('/dashboard') ||
    location.pathname.startsWith('/systems/');
  // Purchase-system links sent to external vendors/transporters/receivers -
  // standalone documents, no storefront chrome.
  const isPurchasePublicPage = [
    '/confirm-po/', '/transporter-confirmation/', '/receiver-confirmation/',
    '/vendor-portal/', '/vendor/', '/transporter-portal/', '/receiver-portal/', '/feedback',
    '/trader-invoice-form',
  ].some((prefix) => location.pathname.startsWith(prefix));
  const hideChrome = isLoginPage || isConsolePage || isPurchasePublicPage;

  return (
    <div className="min-h-screen flex flex-col font-sans text-charcoal bg-white">
      {!hideChrome && <AgeVerificationModal />}
      {!hideChrome && <Navbar toggleCart={toggleCart} />}
      {!hideChrome && <CartDrawer isOpen={isCartOpen} toggleCart={toggleCart} />}

      <main className={isConsolePage || isPurchasePublicPage ? '' : 'flex-1'}>
        <Routes>
          {/* --- Storefront (public) --- */}
          <Route path="/" element={<Home />} />
          <Route path="/shop" element={<Shop />} />
          <Route path="/product/:id" element={<ProductDetail />} />
          <Route path="/register" element={<PublicRegister />} />
          <Route path="/feedback" element={<FeedbackPortal />} />
          <Route path="/trader-invoice-form" element={<PublicTraderInvoiceForm />} />

          {/* --- Purchase system public links (sent to vendors/transporters/receivers, no login) --- */}
          <Route path="/confirm-po/:id" element={<VendorConfirmation />} />
          <Route path="/transporter-confirmation/:id" element={<TransporterConfirmation />} />
          <Route path="/receiver-confirmation/:id" element={<ReceiverConfirmation />} />
          <Route path="/vendor-portal/:vendorId" element={<VendorPortal />} />
          <Route path="/vendor/:vendorId" element={<VendorPortal />} />
          <Route path="/transporter-portal/:transporterId" element={<TransporterPortal />} />
          <Route path="/receiver-portal/:receiverId" element={<ReceiverPortal />} />
          <Route
            path="/login"
            element={
              user ? (
                <Navigate
                  to={
                    isUserSuperadmin(user)
                      ? '/dashboard/admin'
                      : (() => {
                        const vis = getVisibleSystems(user);
                        return vis.some((s) => s.id === 'checklist')
                          ? '/dashboard/admin'
                          : (vis[0]?.subtabs?.find((st) => st.to && st.type !== 'header')?.to || '/systems/profile');
                      })()
                  }
                  replace
                />
              ) : (
                <Login />
              )
            }
          />

          {/* --- Checklist (source-of-truth system, native /dashboard/* URLs) --- */}
          <Route
            path="/dashboard/*"
            element={
              <ConsoleRoute systemId="checklist">
                <Provider store={checklistStore}>
                  <QueryClientProvider client={checklistQueryClient}>
                    <ChecklistDashboard />
                  </QueryClientProvider>
                </Provider>
              </ConsoleRoute>
            }
          />

          {/* --- HR / Inventory / Petty Cash --- */}
          <Route
            path="/systems/hr/*"
            element={
              <ConsoleRoute systemId="hr">
                <HrApp />
              </ConsoleRoute>
            }
          />
          <Route
            path="/systems/inventory/*"
            element={
              <ConsoleRoute systemId="inventory">
                <InventoryApp />
              </ConsoleRoute>
            }
          />
          <Route
            path="/systems/petty-cash/*"
            element={
              <ConsoleRoute systemId="petty-cash">
                <PettyCashApp />
              </ConsoleRoute>
            }
          />
          <Route
            path="/systems/purchase/*"
            element={
              <ConsoleRoute systemId="purchase">
                <PurchaseApp />
              </ConsoleRoute>
            }
          />
          <Route
            path="/systems/master-setting/*"
            element={
              <ConsoleRoute systemId="master-setting">
                <MasterSetting />
              </ConsoleRoute>
            }
          />
          {/* Legacy root redirects for master-setting direct URLs */}
          <Route
            path="/master-setting/*"
            element={<Navigate to="/systems/master-setting" replace />}
          />
          <Route
            path="/master-settings/*"
            element={<Navigate to="/systems/master-setting" replace />}
          />
          <Route
            path="/systems/whatsapp/*"
            element={
              <ConsoleRoute systemId="whatsapp">
                <BroadcastDashboard />
              </ConsoleRoute>
            }
          />
          <Route
            path="/systems/sales-analytics/*"
            element={
              <ConsoleRoute systemId="sale-analytics">
                <StockBalanceDashboard />
              </ConsoleRoute>
            }
          />
          <Route
            path="/systems/stock-report/valuation"
            element={
              <ConsoleRoute systemId="stock-report">
                <ValuationReport />
              </ConsoleRoute>
            }
          />
          <Route
            path="/systems/stock-report/current"
            element={
              <ConsoleRoute systemId="stock-report">
                <CurrentStock />
              </ConsoleRoute>
            }
          />
          <Route
            path="/systems/stock-report/report"
            element={
              <ConsoleRoute systemId="stock-report">
                <StockReport />
              </ConsoleRoute>
            }
          />
          <Route
            path="/systems/stock-report/report-2"
            element={
              <ConsoleRoute systemId="stock-report">
                <StockReport2 />
              </ConsoleRoute>
            }
          />
          <Route
            path="/systems/stock-report/not-sold"
            element={
              <ConsoleRoute systemId="stock-report">
                <NotSoldStock />
              </ConsoleRoute>
            }
          />
          <Route
            path="/systems/stock-report/req-stock"
            element={
              <ConsoleRoute systemId="stock-report">
                <ReqStockReport />
              </ConsoleRoute>
            }
          />
          <Route
            path="/systems/stock-report/bio-order"
            element={
              <ConsoleRoute systemId="stock-report">
                <BioOrderDashboard />
              </ConsoleRoute>
            }
          />
          <Route
            path="/systems/stock-report/*"
            element={
              <ConsoleRoute systemId="stock-report">
                <StockBalance />
              </ConsoleRoute>
            }
          />
          <Route
            path="/systems/business-overview/*"
            element={
              <ConsoleRoute systemId="business-overview">
                <BusinessOverviewApp />
              </ConsoleRoute>
            }
          />
          <Route
            path="/systems/home"
            element={
              <ConsoleRoute>
                <MobileHome />
              </ConsoleRoute>
            }
          />
          <Route
            path="/systems/profile"
            element={
              <ConsoleRoute>
                <ProfilePage />
              </ConsoleRoute>
            }
          />
          <Route
            path="/training"
            element={
              <ConsoleRoute>
                <ProfilePage />
              </ConsoleRoute>
            }
          />

          {/* Catch all */}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>

      {!hideChrome && <Footer />}
    </div>
  );
};

function App() {
  return (
    <AuthProvider>
      <CartProvider>
        <DialogProvider>
          <Router>
            <AppLayout />
          </Router>
        </DialogProvider>
      </CartProvider>
    </AuthProvider>
  );
}

export default App;
