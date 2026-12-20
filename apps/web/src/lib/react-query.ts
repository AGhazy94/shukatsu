import { QueryClient } from "@tanstack/react-query";
import { NotConnected } from "./api-client";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // A 401 means no session, so retrying cannot help; other failures get one more try.
      retry: (failures, error) => !(error instanceof NotConnected) && failures < 1,
      // The AI writes to the same database from another process, so every screen reads again on
      // mount and focus; the cached copy shows meanwhile, and the server is on this computer.
      refetchOnWindowFocus: true,
      staleTime: 0,
    },
  },
});
