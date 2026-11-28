import { useQuery } from '@tanstack/react-query'
import type { StorageStatsResponse } from '@/types'
import { apiRequest } from '@/api/client'
import { OPS_STORAGE_STATS_QUERY_KEY } from '@/lib/opsQueryCache'

export function useStorageStats() {
  return useQuery({
    queryKey: OPS_STORAGE_STATS_QUERY_KEY,
    queryFn: () => apiRequest<StorageStatsResponse>('/api/ops/storage/stats'),
  })
}
