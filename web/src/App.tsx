import { AppShell, Button, Center, Group, Loader, Title } from '@mantine/core';
import { lazy, Suspense, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, type User } from './api';
import { ChangePasswordPage } from './pages/ChangePasswordPage';
import { HostScreen } from './pages/HostScreen';
import { LoginPage } from './pages/LoginPage';
import { SimulatorScreen } from './pages/SimulatorScreen';
import { PaperScreen } from './pages/PaperScreen';
import { ForgotPasswordPage, ResetPasswordPage } from './pages/PasswordResetPages';

// Admin screens (with charts) load only when an admin opens them, keeping the host screen light on tablets.
const AdminScreen = lazy(() => import('./admin/AdminScreen').then((m) => ({ default: m.AdminScreen })));

export function App() {
  const queryClient = useQueryClient();
  const [page, setPage] = useState<'host' | 'simulator' | 'admin' | 'paper'>('host');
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

  if (me.isPending) {
    return (
      <Center h="100vh">
        <Loader />
      </Center>
    );
  }

  if (resetToken) {
    return (
      <ResetPasswordPage
        token={resetToken}
        onDone={() => {
          window.history.replaceState(null, '', '/');
          setResetToken(null);
          setUser(null);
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
  const signOut = async () => {
    await api.logout();
    queryClient.clear();
    setUser(null);
  };
  if (page === 'simulator' || page === 'paper' || (page === 'admin' && user.role === 'ADMIN')) {
    return (
      <AppShell header={{ height: 56 }} padding="md">
        <AppShell.Header>
          <Group h="100%" px="md" justify="space-between">
            <Title order={4}>{page === 'admin' ? 'Admin' : page === 'paper' ? 'Enter paper tokens' : 'WhatsApp simulator'}</Title>
            <Button variant="default" size="sm" onClick={() => setPage('host')}>
              ← Back to host screen
            </Button>
          </Group>
        </AppShell.Header>
        <AppShell.Main>
          {page === 'admin' ? (
            <Suspense fallback={<Loader />}>
              <AdminScreen user={user} />
            </Suspense>
          ) : page === 'paper' ? (
            <PaperScreen />
          ) : (
            <SimulatorScreen />
          )}
        </AppShell.Main>
      </AppShell>
    );
  }
  return <HostScreen user={user} onSignOut={signOut} onOpenSimulator={() => setPage('simulator')} onOpenAdmin={() => setPage('admin')} onOpenPaper={() => setPage('paper')} />;
}
