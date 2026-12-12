import { Routes, Route, Navigate, Outlet } from 'react-router-dom';
import { useAuth } from './auth/AuthContext.jsx';
import Layout from './components/Layout.jsx';
import LoginPage from './pages/LoginPage.jsx';
import ReposPage from './pages/ReposPage.jsx';
import RepoLayout from './pages/RepoLayout.jsx';
import ChatPage from './pages/ChatPage.jsx';
import ReviewPage from './pages/ReviewPage.jsx';
import CicdPage from './pages/CicdPage.jsx';

// Everything except /login requires a session. The server still checks auth on every API call.
function Protected() {
  const { user, loading } = useAuth();
  if (loading) return <div className="p-8 text-zinc-400">Loading…</div>;
  if (!user) return <Navigate to="/login" replace />;
  return (
    <Layout>
      <Outlet />
    </Layout>
  );
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<Protected />}>
        <Route path="/" element={<ReposPage />} />
        <Route path="/repo/:id" element={<RepoLayout />}>
          <Route index element={<ChatPage />} />
          <Route path="review" element={<ReviewPage />} />
          <Route path="cicd" element={<CicdPage />} />
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}