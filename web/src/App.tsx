import { Center, Loader } from '@mantine/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, type User } from './api';
import { ChangePasswordPage } from './pages/ChangePasswordPage';
import { FloorPage } from './pages/FloorPage';
import { LoginPage } from './pages/LoginPage';

export function App() {
  const queryClient = useQueryClient();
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

  const user = me.data ?? null;
  if (!user) return <LoginPage onSignedIn={setUser} />;
  if (user.mustChangePassword) {
    return <ChangePasswordPage user={user} onDone={() => setUser({ ...user, mustChangePassword: false })} />;
  }
  return (
    <FloorPage
      user={user}
      onSignOut={async () => {
        await api.logout();
        queryClient.clear();
        setUser(null);
      }}
    />
  );
}
