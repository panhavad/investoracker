import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppProvider, useApp } from './state.jsx';
import { loadPartsWhenIdle } from './parts.js';
import { Part } from './components/Loader.jsx';

const page = (part, name, props) => <Part key={part} part={part} name={name} {...props} />;

function AdminOnly({ children }) {
  return useApp().user.role === 'admin' ? children : <Navigate to="/app" replace />;
}

function App({ initial }) {
  useEffect(loadPartsWhenIdle, []);
  return (
    <BrowserRouter>
      <AppProvider initial={initial}>
        <Routes>
          <Route path="/" element={page('public', 'Landing')} />
          <Route path="/login" element={page('public', 'Auth', { mode: 'login' })} />
          <Route path="/register" element={page('public', 'Auth', { mode: 'register' })} />
          <Route path="/app" element={page('shell', 'Shell')}>
            <Route index element={page('portfolio', 'Overview')} />
            <Route path="platform/:id" element={page('portfolio', 'Platform')} />
            <Route path="holdings" element={page('portfolio', 'Holdings')} />
            <Route path="holding/:id" element={page('portfolio', 'Holding')} />
            <Route path="transactions" element={page('portfolio', 'Transactions')} />
            <Route path="account" element={page('manage', 'Account')} />
            <Route path="admin/users" element={<AdminOnly>{page('manage', 'AdminUsers')}</AdminOnly>} />
            <Route path="admin/licenses" element={<AdminOnly>{page('manage', 'AdminLicenses')}</AdminOnly>} />
            <Route path="admin/settings" element={<AdminOnly>{page('manage', 'AdminSettings')}</AdminOnly>} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AppProvider>
    </BrowserRouter>
  );
}

export function start(root, initial) {
  createRoot(root).render(<StrictMode><App initial={initial} /></StrictMode>);
}