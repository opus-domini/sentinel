import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { fetchSentinelMeta } from '@/api/meta'
import { META_QUERY_KEY } from '@/lib/opsQueryCache'

export function useSentinelMeta() {
  const metaQuery = useQuery({
    queryKey: META_QUERY_KEY,
    queryFn: ({ signal }) => fetchSentinelMeta(signal),
    retry: 2,
    staleTime: 60_000,
  })

  const value = useMemo(
    () =>
      metaQuery.data ?? {
        tokenRequired: false,
        defaultCwd: '',
        version: 'dev',
        timezone: 'UTC',
        locale: '',
        hostname: '',
        processUser: '',
        userSwitchMethod: '',
        isRoot: false,
        canSwitchUser: false,
        allowedUsers: [] as Array<string>,
        unauthorized: false,
      },
    [metaQuery.data],
  )

  // MetaContext hands this object to every consumer, so it has to keep the
  // identity of the memoized snapshot above instead of being rebuilt per
  // render.
  return useMemo(
    () => ({
      tokenRequired: value.tokenRequired,
      defaultCwd: value.defaultCwd,
      version: value.version,
      timezone: value.timezone,
      locale: value.locale,
      hostname: value.hostname,
      processUser: value.processUser,
      userSwitchMethod: value.userSwitchMethod,
      isRoot: value.isRoot,
      canSwitchUser: value.canSwitchUser,
      allowedUsers: value.allowedUsers,
      unauthorized: value.unauthorized,
      loaded: metaQuery.isFetched,
    }),
    [metaQuery.isFetched, value],
  )
}
