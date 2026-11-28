import { useCallback, useEffect, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { Clock3, Cpu, Gauge, HardDrive, Layers3, MemoryStick, ShieldAlert } from 'lucide-react'
import type { OpsMetricsResponse, OpsOverviewResponse } from '@/types'
import type { MetricsSnapshot } from '@/lib/metricsSnapshot'
import type { MetricsTab } from '@/components/metrics/MetricPanels'
import AppSectionTitle from '@/components/layout/AppSectionTitle'
import AppShell from '@/components/layout/AppShell'
import ConnectionBadge from '@/components/ConnectionBadge'
import {
  METRICS_TABS,
  MetricFocusNotice,
  MetricPanel,
  MetricsSkeleton,
  MetricsTabButton,
  PostureStat,
  SectionHeading,
  StatusPill,
} from '@/components/metrics/MetricPanels'
import {
  NetworkTabPanel,
  RuntimeTabPanel,
  SaturationTabPanel,
  SensorsTabPanel,
} from '@/components/metrics/MetricsTabPanels'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { ScrollArea } from '@/components/ui/scroll-area'
import { useMetaContext } from '@/contexts/MetaContext'
import { useOpsEvents, useOpsEventsReconnect } from '@/hooks/useOpsEvents'
import { apiRequest } from '@/api/client'
import {
  OPS_METRICS_QUERY_KEY,
  OPS_OVERVIEW_QUERY_KEY,
  isOpsWsMessage,
  metricsCacheValueFromMessage,
} from '@/lib/opsQueryCache'
import { parseMetricsSearch } from '@/lib/deepLinks'
import { formatBytes, formatDurationLong, formatPercentValue } from '@/lib/format'
import {
  SAMPLE_RATE,
  SPARKLINE_COLORS,
  buildMetricsFooterSummary,
  buildMetricsTrends,
  formatBootTime,
  formatCount,
  formatMaybeBytes,
  toMetricsSnapshot,
} from '@/lib/metricsFormat'
import {
  computeByteRate,
  percentSeverity,
  presentMetricPosture,
  presentMetricSignal,
} from '@/lib/metricsView'
import { toErrorMessage } from '@/lib/utils'

function MetricsPage() {
  const routeSearch = Route.useSearch()
  const search = parseMetricsSearch(routeSearch)
  const navigate = Route.useNavigate()
  const { hostname, timezone, locale } = useMetaContext()
  const api = apiRequest
  const queryClient = useQueryClient()

  const [history, setHistory] = useState<Array<{ snapshot: MetricsSnapshot; timestamp: number }>>(
    [],
  )
  const [activeTab, setActiveTab] = useState<MetricsTab>('saturation')
  const [appliedFocusKey, setAppliedFocusKey] = useState('')

  const overviewQuery = useQuery({
    queryKey: OPS_OVERVIEW_QUERY_KEY,
    queryFn: async () => {
      const data = await api<OpsOverviewResponse>('/api/ops/overview')
      return data.overview
    },
  })

  const metricsQuery = useQuery({
    queryKey: OPS_METRICS_QUERY_KEY,
    queryFn: async () => {
      const data = await api<OpsMetricsResponse>('/api/ops/metrics')
      return data
    },
  })

  const overview = overviewQuery.data ?? null
  const metrics = metricsQuery.data?.metrics ?? null
  const posture = metricsQuery.data?.posture ?? null
  const overviewLoading = overviewQuery.isLoading
  const metricsLoading = metricsQuery.isLoading
  const overviewError =
    overviewQuery.error != null
      ? toErrorMessage(overviewQuery.error, 'failed to load overview')
      : ''
  const metricsError =
    metricsQuery.error != null ? toErrorMessage(metricsQuery.error, 'failed to load metrics') : ''
  const focusedMetric = search.signal ? presentMetricSignal(search.signal) : null
  const metricsAvailable = metrics != null
  const focusKey =
    metricsAvailable && focusedMetric != null
      ? `${focusedMetric.tab}:${focusedMetric.elementID}`
      : ''

  if (focusKey !== appliedFocusKey) {
    setAppliedFocusKey(focusKey)
    if (focusedMetric != null) {
      setActiveTab(focusedMetric.tab)
    }
  }

  useEffect(() => {
    const rawSearch = new URLSearchParams(window.location.search)
    const canonicalSearch = new URLSearchParams()
    if (search.signal) canonicalSearch.set('signal', search.signal)
    if (search.focusAt) canonicalSearch.set('focusAt', search.focusAt)
    if (rawSearch.toString() === canonicalSearch.toString()) return
    void navigate({
      search: search.signal
        ? {
            signal: search.signal,
            ...(search.focusAt ? { focusAt: search.focusAt } : {}),
          }
        : {},
      replace: true,
    })
  }, [navigate, search.focusAt, search.signal])

  useEffect(() => {
    if (!metricsAvailable || focusedMetric == null) return
    const frame = window.requestAnimationFrame(() => {
      const element = document.getElementById(focusedMetric.elementID)
      if (element == null) return
      element.scrollIntoView({ behavior: 'smooth', block: 'center' })
      element.focus({ preventScroll: true })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [focusedMetric, metricsAvailable])

  const refreshOverview = useCallback(async () => {
    await queryClient.refetchQueries({
      queryKey: OPS_OVERVIEW_QUERY_KEY,
      exact: true,
    })
  }, [queryClient])

  const refreshMetrics = useCallback(async () => {
    await queryClient.refetchQueries({
      queryKey: OPS_METRICS_QUERY_KEY,
      exact: true,
    })
  }, [queryClient])

  const refreshPage = useCallback(() => {
    void refreshOverview()
    void refreshMetrics()
  }, [refreshOverview, refreshMetrics])
  const forceReconnectOpsEvents = useOpsEventsReconnect()
  const resyncPage = useCallback(() => {
    forceReconnectOpsEvents()
    refreshPage()
  }, [forceReconnectOpsEvents, refreshPage])

  const handleWSMessage = useCallback(
    (message: unknown) => {
      if (!isOpsWsMessage(message)) return
      switch (message.type) {
        case 'ops.overview.updated':
          queryClient.setQueryData(OPS_OVERVIEW_QUERY_KEY, message.payload.overview)
          break
        case 'ops.metrics.updated': {
          const next = metricsCacheValueFromMessage(message)
          if (next == null) break
          setHistory((current) => {
            const seeded =
              current.length === 0 && metrics != null
                ? [
                    {
                      snapshot: toMetricsSnapshot(metrics),
                      timestamp: metricsQuery.dataUpdatedAt || Date.now(),
                    },
                  ]
                : current
            return [
              ...seeded,
              { snapshot: toMetricsSnapshot(next.metrics), timestamp: Date.now() },
            ].slice(-150)
          })
          queryClient.setQueryData(OPS_METRICS_QUERY_KEY, next)
          break
        }
        default:
          break
      }
    },
    [metrics, metricsQuery.dataUpdatedAt, queryClient],
  )

  const connectionState = useOpsEvents(handleWSMessage)
  const footerSummary = buildMetricsFooterSummary({
    overviewError,
    metricsError,
    overviewLoading,
    metricsLoading,
  })

  const { snapshots, ts } = useMemo(() => {
    const entries =
      history.length === 0 && metrics != null
        ? [
            {
              snapshot: toMetricsSnapshot(metrics),
              timestamp: metricsQuery.dataUpdatedAt,
            },
          ]
        : history
    return {
      snapshots: entries.map((entry) => entry.snapshot),
      ts: entries.map((entry) => entry.timestamp),
    }
  }, [history, metrics, metricsQuery.dataUpdatedAt])

  const trends = useMemo(() => buildMetricsTrends(snapshots, ts), [snapshots, ts])
  const rxRate = computeByteRate(trends.rx.values, trends.rx.timestamps)
  const txRate = computeByteRate(trends.tx.values, trends.tx.timestamps)
  const risk = presentMetricPosture(posture)
  const activeTabMeta = METRICS_TABS.find((tab) => tab.id === activeTab) ?? METRICS_TABS[0]

  return (
    <AppShell>
      <main className="grid h-full min-h-0 min-w-0 grid-cols-1 grid-rows-[44px_1fr_28px] bg-[radial-gradient(circle_at_18%_-12%,var(--section-glow-brand),transparent_34%),radial-gradient(circle_at_88%_0%,var(--section-glow-ok),transparent_28%),var(--background)]">
        <header className="flex min-w-0 items-center justify-between gap-2 border-b border-border bg-card px-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <AppSectionTitle hostname={hostname} section="metrics" />
          </div>
          <div className="flex items-center gap-1.5">
            <StatusPill severity={risk.severity} label={risk.label} />
            <ConnectionBadge state={connectionState} onClick={resyncPage} />
          </div>
        </header>

        <ScrollArea className="h-full min-h-0 overflow-hidden">
          <div className="grid gap-4 p-3">
            {metricsLoading && <MetricsSkeleton />}

            {metricsError !== '' && (
              <div className="grid gap-2 rounded-lg border border-dashed border-destructive/40 bg-destructive/10 p-3">
                <p className="text-[12px] text-destructive-foreground">{metricsError}</p>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-7 w-fit text-[11px]"
                  onClick={refreshPage}
                >
                  Try again
                </Button>
              </div>
            )}

            {!metricsLoading && metrics == null && metricsError === '' && (
              <EmptyState variant="inline" className="grid gap-2 p-3 text-[12px]">
                <p>No metric sample received yet.</p>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-7 w-fit text-[11px]"
                  onClick={refreshPage}
                >
                  Refresh metrics
                </Button>
              </EmptyState>
            )}

            {!metricsLoading && metrics != null && (
              <>
                {search.signal && (
                  <MetricFocusNotice signal={search.signal} focusAt={search.focusAt} />
                )}
                <section className="grid gap-3">
                  <div className="grid overflow-hidden rounded-lg border border-brand-glow/30 bg-[linear-gradient(135deg,color-mix(in_srgb,var(--brand-glow)_13%,var(--surface-elevated)),var(--surface-elevated)_56%,color-mix(in_srgb,var(--brand-accent)_10%,var(--surface-overlay)))] p-3 sm:p-4">
                    <div className="grid gap-4 lg:grid-cols-[1.45fr_1fr_1fr_1fr] lg:items-center">
                      <div className="flex min-w-0 items-center justify-between gap-3">
                        <div className="min-w-0 space-y-1">
                          <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-primary-text">
                            Host posture
                          </p>
                          <p className="text-[28px] font-semibold leading-none text-foreground">
                            {risk.label}
                          </p>
                          <p className="text-[11px] leading-4 text-secondary-foreground">
                            {risk.detail}
                          </p>
                        </div>
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-brand-glow/25 bg-brand-ink/60 text-brand-glow">
                          <ShieldAlert className="h-4 w-4" />
                        </span>
                      </div>
                      <PostureStat
                        label="Host up"
                        value={formatDurationLong(metrics.hostUptimeSec)}
                        sub={`boot ${formatBootTime(metrics.bootTime, timezone, locale)}`}
                        Icon={Clock3}
                        sampleRate={SAMPLE_RATE.uptime}
                      />
                      <PostureStat
                        label="Threads"
                        value={formatCount(metrics.threadCount, locale)}
                        sub={`${formatCount(metrics.processCount, locale)} processes`}
                        Icon={Layers3}
                        sampleRate={SAMPLE_RATE.process}
                      />
                      <PostureStat
                        label="Load / core"
                        value={metrics.loadPerCPU >= 0 ? metrics.loadPerCPU.toFixed(2) : '-'}
                        sub={`${metrics.loadAvg1.toFixed(2)} load · ${metrics.cpuCount} cores`}
                        Icon={Gauge}
                        sampleRate={SAMPLE_RATE.live}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
                    <MetricPanel
                      title="CPU"
                      signal="cpu"
                      focused={search.signal === 'cpu'}
                      value={formatPercentValue(metrics.cpuPercent)}
                      detail={`${metrics.cpuCount} cores · load ${metrics.loadAvg1.toFixed(2)}`}
                      Icon={Cpu}
                      severity={percentSeverity(metrics.cpuPercent, 80, 90)}
                      percent={metrics.cpuPercent}
                      trend={trends.cpu}
                      trendColor={SPARKLINE_COLORS.cpu}
                      trendDomain={[0, 100]}
                      sampleRate={SAMPLE_RATE.live}
                    />
                    <MetricPanel
                      title="Memory"
                      signal="memory"
                      focused={search.signal === 'memory'}
                      value={formatPercentValue(metrics.memPercent)}
                      detail={`${formatBytes(metrics.memUsedBytes)} used · ${formatMaybeBytes(metrics.memAvailableBytes)} free`}
                      Icon={MemoryStick}
                      severity={percentSeverity(metrics.memPercent, 80, 90)}
                      percent={metrics.memPercent}
                      trend={trends.memory}
                      trendColor={SPARKLINE_COLORS.memory}
                      trendDomain={[0, 100]}
                      sampleRate={SAMPLE_RATE.live}
                    />
                    <MetricPanel
                      title="Root disk"
                      signal="rootDisk"
                      focused={search.signal === 'rootDisk'}
                      value={formatPercentValue(metrics.diskPercent)}
                      detail={`${formatMaybeBytes(metrics.diskFreeBytes)} free · ${formatBytes(metrics.diskTotalBytes)} total`}
                      Icon={HardDrive}
                      severity={percentSeverity(metrics.diskPercent, 85, 95)}
                      percent={metrics.diskPercent}
                      trend={trends.disk}
                      trendColor={SPARKLINE_COLORS.disk}
                      trendDomain={[0, 100]}
                      sampleRate={SAMPLE_RATE.disk}
                    />
                  </div>
                </section>

                <section className="grid gap-2">
                  <div
                    role="tablist"
                    aria-label="Metric contexts"
                    className="grid grid-cols-1 gap-1 rounded-lg border border-border-subtle bg-surface-overlay p-1 sm:grid-cols-2 xl:grid-cols-4"
                  >
                    {METRICS_TABS.map((tab) => (
                      <MetricsTabButton
                        key={tab.id}
                        tab={tab}
                        active={activeTab === tab.id}
                        onSelect={setActiveTab}
                      />
                    ))}
                  </div>
                </section>

                <section
                  id={`metrics-panel-${activeTab}`}
                  role="tabpanel"
                  aria-labelledby={`metrics-tab-${activeTab}`}
                  className="grid gap-2"
                >
                  <SectionHeading title={activeTabMeta.label} detail={activeTabMeta.detail} />

                  {activeTab === 'saturation' && (
                    <SaturationTabPanel
                      metrics={metrics}
                      trends={trends}
                      locale={locale}
                      focusedSignal={search.signal}
                    />
                  )}

                  {activeTab === 'network' && (
                    <NetworkTabPanel
                      metrics={metrics}
                      trends={trends}
                      rxRate={rxRate}
                      txRate={txRate}
                      locale={locale}
                    />
                  )}

                  {activeTab === 'sensors' && (
                    <SensorsTabPanel
                      metrics={metrics}
                      snapshots={snapshots}
                      timestamps={ts}
                      locale={locale}
                      focusedSignal={search.signal}
                    />
                  )}

                  {activeTab === 'runtime' && (
                    <RuntimeTabPanel
                      metrics={metrics}
                      overview={overview}
                      trends={trends}
                      locale={locale}
                    />
                  )}
                </section>
              </>
            )}
          </div>
        </ScrollArea>

        <footer
          aria-live="polite"
          className="flex items-center justify-between gap-2 overflow-hidden border-t border-border bg-card px-2.5 text-[12px] text-secondary-foreground"
        >
          <span className="min-w-0 flex-1 truncate">{footerSummary}</span>
        </footer>
      </main>
    </AppShell>
  )
}

export const Route = createFileRoute('/metrics')({
  validateSearch: parseMetricsSearch,
  component: MetricsPage,
})
