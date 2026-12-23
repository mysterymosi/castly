import { useMutation } from "@tanstack/react-query"

import { queryClient, trpcQuery } from "@/trpc/query-client"

/** Shown at 64pt at most, and not every image provider makes thumbnails: keep the file small. */
export const AVATAR_UPLOAD_WIDTH = 512

/** Sets the booker's profile photo (null removes it) and writes the result into the cache. */
export function useSetBookerAvatar() {
  const mutation = useMutation(
    trpcQuery.booker.setAvatar.mutationOptions({
      onSuccess: (data) =>
        queryClient.setQueryData(trpcQuery.booker.getProfile.queryKey(), data),
    })
  )
  return {
    setAvatar: async (mediaId: string | null) => {
      await mutation.mutateAsync({ mediaId })
    },
    isPending: mutation.isPending,
  }
}
