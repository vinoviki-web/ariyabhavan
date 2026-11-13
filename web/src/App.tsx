import { lazy, Suspense, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, type User } from './api';
import { ChangePasswordPage } from './pages/ChangePasswordPage';
import { HostScreen } from './pages/HostScreen';
import { LoginPage } from './pages/LoginPage';
import { SimulatorScreen } from './pages/SimulatorScreen';
import { PaperScreen } from './pages/PaperScreen';
import { QueueScreen } from './pages/QueueScreen';
import { FloorScreen } from './pages/FloorScreen';
import { ForgotPasswordPage, ResetPasswordPage } from './pages/PasswordResetPages';
import { AppShell, useHashPage, useWhatsAppMode } from './shell/AppShell';
import { allowedPage } from './shell/routes';
import { FullPageLoader } from './ui/FullPageLoader';

// Admin screens (with charts) load only when an admin opens them, keeping the host screen light on tablets.
const AdminScreen = lazy(() => import('./admin/AdminScreen').then((m) => ({ default: m.AdminScreen })));

export function App() {
  const queryClient = useQueryClient();
  const [forgot, setForgot] = useState(false);
  const [resetToken, setResetToken] = useState(() => new URLSearchParams(window.location.search).get('reset'));
  const me = useQuery({
    queryKey: ['me'],
    queryFn: async () => {
      try {
        return (await api.me()).user;
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return null;
        throw e;
      }
    },
  });

  const setUser = (user: User | null) => queryClient.setQueryData(['me'], user);

  if (me.isPending) return <FullPageLoader />;

  if (resetToken) {
    const leaveReset = () => {
      window.history.replaceState(null, '', '/');
      setResetToken(null);
      setUser(null);
    };
    return (
      <ResetPasswordPage
        token={resetToken}
        onDone={leaveReset}
        onForgot={() => {
          leaveReset();
          setForgot(true);
        }}
      />
    );
  }
  const user = me.data ?? null;
  if (!user) {
    if (forgot) return <ForgotPasswordPage onBack={() => setForgot(false)} />;
    return <LoginPage onSignedIn={setUser} onForgot={() => setForgot(true)} />;
  }
  if (user.mustChangePassword) {
    return <ChangePasswordPage user={user} onDone={() => setUser({ ...user, mustChangePassword: false })} />;
  }
  return <SignedIn user={user} onSignedOut={() => setUser(null)} />;
}

function SignedIn({ user, onSignedOut }: { user: User; onSignedOut: () => void }) {
  const queryClient = useQueryClient();
  const page = allowedPage(useHashPage(), user.role, useWhatsAppMode());
  const signOut = async () => {
    await api.logout();
    // Drop everything cached for this user, but keep the ['me'] entry itself:
    // App watches it, and setting it to null is what shows the sign-in page.
    queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== 'me' });
    onSignedOut();
  };

  return (
    <AppShell user={user} page={page} onSignOut={signOut}>
      {page === 'dashboard' && <HostScreen user={user} />}
      {page === 'queue' && <QueueScreen user={user} />}
      {page === 'floor' && <FloorScreen user={user} />}
      {page === 'paper' && <PaperScreen />}
      {page === 'simulator' && <SimulatorScreen />}
      {page === 'admin' && (
        <Suspense fallback={<FullPageLoader inline />}>
          <AdminScreen user={user} />
        </Suspense>
      )}
    </AppShell>
  );
}
