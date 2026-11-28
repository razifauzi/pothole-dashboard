import { QueryCache, QueryClient } from "@tanstack/react-query";
import { isApiError } from "./client";
import { queryKeys } from "./query-keys";

export function createQueryClient(): QueryClient {
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({
      // An expired session on any query logs the user out (guards redirect to /login).
      onError: (error, query) => {
        if (query.queryKey[0] !== queryKeys.me[0] && isApiError(error) && error.status === 401) {
          client.setQueryData(queryKeys.me, null);
        }
      },
    }),
    defaultOptions: {
      queries: {
        staleTime: 15_000,
        // Retry network/5xx errors twice; never retry 4xx.
        retry: (failureCount, error) =>
          failureCount < 2 && !(isApiError(error) && error.status >= 400 && error.status < 500),
      },
    },
  });
  return client;
}
