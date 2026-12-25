import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import '@fontsource-variable/figtree';
import './styles.css';
import './screens.css';
import { AppProvider, useApp } from './state.jsx';
import { Shell } from './components/Shell.jsx';
import { Auth, Landing } from './pages/Public.jsx';
import { Holding, Holdings, Overview, Platform, Transactions } from './pages/Portfolio.jsx';
import { Account, AdminLicenses, AdminSettings, AdminUsers } from './pages/Manage.jsx';

function AdminOnly({ children }) {
  return useApp().user.role === 'admin' ? children : <Navigate to="/app" replace />;
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <AppProvider>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/login" element={<Auth mode="login" />} />
          <Route path="/register" element={<Auth mode="register" />} />
          <Route path="/app" element={<Shell />}>
            <Route index element={<Overview />} />
            <Route path="platform/:id" element={<Platform />} />
            <Route path="holdings" element={<Holdings />} />
            <Route path="holding/:id" element={<Holding />} />
            <Route path="transactions" element={<Transactions />} />
            <Route path="account" element={<Account />} />
            <Route path="admin/users" element={<AdminOnly><AdminUsers /></AdminOnly>} />
            <Route path="admin/licenses" element={<AdminOnly><AdminLicenses /></AdminOnly>} />
            <Route path="admin/settings" element={<AdminOnly><AdminSettings /></AdminOnly>} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AppProvider>
    </BrowserRouter>
  </StrictMode>,
);
