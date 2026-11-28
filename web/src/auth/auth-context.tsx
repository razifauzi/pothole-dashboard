import type { User } from "@pothole/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, useContext, useMemo, type ReactNode } from "react";
import { isApiError } from "@/api/client";
import { getMe, login as loginRequest, logout as logoutRequest } from "@/api/endpoints";
import { queryKeys } from "@/api/query-keys";

export interface AuthContextValue {
  user: User | null;
  isLoading: boolean;
  login(email: string, password: string): Promise<User>;
  logout(): Promise<void>;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

async function fetchCurrentUser(): Promise<User | null> {
  try {
    return await getMe();
  } catch (error) {
    if (isApiError(error) && error.status === 401) return null;
    throw error;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const me = useQuery({ queryKey: queryKeys.me, queryFn: fetchCurrentUser, staleTime: Infinity, retry: false });

  const value = useMemo<AuthContextValue>(
    () => ({
      user: me.data ?? null,
      isLoading: me.isPending,
      async login(email, password) {
        const user = await loginRequest({ email, password });
        queryClient.setQueryData(queryKeys.me, user);
        return user;
      },
      async logout() {
        try {
          await logoutRequest();
        } finally {
          queryClient.setQueryData(queryKeys.me, null);
          queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== queryKeys.me[0] });
        }
      },
    }),
    [me.data, me.isPending, queryClient],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}
