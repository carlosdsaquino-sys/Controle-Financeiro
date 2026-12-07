import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from '@/context/AuthContext';
import { NotificationsProvider } from '@/context/NotificationsContext';
import { ThemeProvider } from '@/context/ThemeContext';
import ProtectedRoute from '@/components/ProtectedRoute';
import AppLayout from '@/components/layout/AppLayout';
import UsersPage from '@/pages/UsersPage';
import DashboardPage from '@/pages/DashboardPage';
import TeamsPage from '@/pages/TeamsPage';
import CategoriesPage from '@/pages/CategoriesPage';
import ExpensesPage from '@/pages/ExpensesPage';
import BillingPage from '@/pages/BillingPage';
import ReportsPage from '@/pages/ReportsPage';
import LoginPage from '@/pages/LoginPage';
import PlaceholderPage from '@/components/PlaceholderPage';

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
                    element={<DashboardPage />}
                  />
                  <Route
                    path="/lancamentos"
                    element={<ExpensesPage />}
                  />
                  <Route
                    path="/avisos"
                    element={<BillingPage />}
                  />
                  <Route
                    path="/equipes"
                    element={<TeamsPage />}
                  />
                  <Route
                    path="/categorias"
                    element={<CategoriesPage />}
                  />
                  <Route
                    path="/relatorios"
                    element={<ReportsPage />}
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
                    element={<UsersPage />}
                  />
                </Route>
              </Route>

              <Route path="/login" element={<LoginPage />} />

              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </BrowserRouter>
        </NotificationsProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}

export default App;
