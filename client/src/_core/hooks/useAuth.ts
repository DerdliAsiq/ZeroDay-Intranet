import { trpc } from "@/lib/trpc";
import { useCallback } from "react";

export function useAuth() {
  const utils = trpc.useUtils();
  const meQuery = trpc.auth.me.useQuery(undefined, {
    retry: false,
    refetchOnWindowFocus: false,
  });

  const loginMutation = trpc.auth.login.useMutation({
    onSuccess: (user) => {
      utils.auth.me.setData(undefined, user as never);
    },
  });

  const registerMutation = trpc.auth.register.useMutation();

  const logoutMutation = trpc.auth.logout.useMutation({
    onSuccess: () => {
      utils.auth.me.setData(undefined, null);
    },
  });

  const login = useCallback(
    async (identifier: string, password: string) => {
      const user = await loginMutation.mutateAsync({ identifier, password });
      await utils.auth.me.invalidate();
      return user;
    },
    [loginMutation, utils]
  );

  const register = useCallback(
    async (input: { name: string; username: string; password: string; email?: string; specialtyIds?: number[] }) => {
      return registerMutation.mutateAsync(input as never);
    },
    [registerMutation]
  );

  const logout = useCallback(async () => {
    try {
      await logoutMutation.mutateAsync();
    } finally {
      utils.auth.me.setData(undefined, null);
      await utils.auth.me.invalidate();
    }
  }, [logoutMutation, utils]);

  return {
    user: (meQuery.data ?? null) as { id: number; email: string | null; name: string | null; role: string } | null,
    loading: meQuery.isLoading || logoutMutation.isPending,
    error: (meQuery.error ?? logoutMutation.error ?? loginMutation.error ?? null) as unknown as Error | null,
    loginError: loginMutation.error ?? null,
    registerError: registerMutation.error ?? null,
    loggingIn: loginMutation.isPending,
    registering: registerMutation.isPending,
    isAuthenticated: Boolean(meQuery.data),
    login,
    register,
    logout,
    refresh: () => meQuery.refetch(),
  };
}
