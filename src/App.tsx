import { lazy, Suspense, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { AuthProvider } from '@/context/AuthContext';
import { NotificationsProvider } from '@/context/NotificationsContext';
import { ThemeProvider } from '@/context/ThemeContext';
import ProtectedRoute from '@/components/ProtectedRoute';
import AppLayout from '@/components/layout/AppLayout';
import PlaceholderPage from '@/components/PlaceholderPage';

const UsersPage = lazy(() => import('@/pages/UsersPage'));
const DashboardPage = lazy(() => import('@/pages/DashboardPage'));
const TeamsPage = lazy(() => import('@/pages/TeamsPage'));
const CategoriesPage = lazy(() => import('@/pages/CategoriesPage'));
const LocationsPage = lazy(() => import('@/pages/LocationsPage'));
const ExpensesPage = lazy(() => import('@/pages/ExpensesPage'));
const BillingPage = lazy(() => import('@/pages/BillingPage'));
const ReportsPage = lazy(() => import('@/pages/ReportsPage'));
const LoginPage = lazy(() => import('@/pages/LoginPage'));
const ResetPasswordPage = lazy(() => import('@/pages/ResetPasswordPage'));

function RouteFallback() {
  return (
    <div className="flex min-h-[60vh] items-center justify-center">
      <Loader2 className="h-8 w-8 animate-spin text-primary-600" />
    </div>
  );
}

function withSuspense(node: ReactNode) {
  return <Suspense fallback={<RouteFallback />}>{node}</Suspense>;
}

function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <NotificationsProvider>
          <BrowserRouter>
            <Routes>
              <Route element={<ProtectedRoute />}>
                <Route element={<AppLayout />}>
                  <Route
                    path="/"
                    element={withSuspense(<DashboardPage />)}
                  />
                  <Route
                    path="/lancamentos"
                    element={withSuspense(<ExpensesPage />)}
                  />
                  <Route
                    path="/avisos"
                    element={withSuspense(<BillingPage />)}
                  />
                  <Route
                    path="/equipes"
                    element={withSuspense(<TeamsPage />)}
                  />
                  <Route
                    path="/categorias"
                    element={withSuspense(<CategoriesPage />)}
                  />
                  <Route
                    path="/locais"
                    element={withSuspense(<LocationsPage />)}
                  />
                  <Route
                    path="/relatorios"
                    element={withSuspense(<ReportsPage />)}
                  />
                  <Route
                    path="/configuracoes"
                    element={
                      <PlaceholderPage
                        title="Configurações"
                        description="Preferências de exibição. O gerenciamento de usuários e categorias fica nas seções ao lado."
                      />
                    }
                  />
                  <Route
                    path="/configuracoes/usuarios"
                    element={withSuspense(<UsersPage />)}
                  />
                </Route>
              </Route>

              <Route path="/login" element={withSuspense(<LoginPage />)} />
              <Route path="/redefinir-senha" element={withSuspense(<ResetPasswordPage />)} />

              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </BrowserRouter>
        </NotificationsProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}

export default App;
