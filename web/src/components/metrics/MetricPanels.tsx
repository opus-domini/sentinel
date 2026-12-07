import type { ReactNode } from 'react'
import { Gauge, Network, ServerCog, Thermometer } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { MetricPostureSignal, OpsTemperatureSensor } from '@/types'
import type { MetricTrendSeries } from '@/lib/metricsFormat'
import type { MetricSeverity } from '@/lib/metricsView'
import { TooltipHelper } from '@/components/TooltipHelper'
import { ProgressBar } from '@/components/metrics/ProgressBar'
import { Sparkline } from '@/components/metrics/Sparkline'
import { formatPercentValue } from '@/lib/format'
import { formatCelsius, metricTooltip, temperatureSensorDetail } from '@/lib/metricsFormat'
import {
  presentMetricSignal,
  sensorStatusLabel,
  temperatureSensorSeverity,
} from '@/lib/metricsView'
import { cn } from '@/lib/utils'

const METRICS_HERO_SKELETON_KEYS = [
  'metrics-hero-cpu',
  'metrics-hero-memory',
  'metrics-hero-disk',
  'metrics-hero-load',
] as const

const METRICS_MINI_SKELETON_KEYS = [
  'metrics-mini-swap',
  'metrics-mini-inodes',
  'metrics-mini-processes',
  'metrics-mini-threads',
  'metrics-mini-pressure',
  'metrics-mini-network',
  'metrics-mini-runtime',
  'metrics-mini-gc',
] as const

const METRIC_ICON_COLOR = 'var(--brand-glow)'

export type MetricsTab = 'saturation' | 'network' | 'sensors' | 'runtime'

export const METRICS_TABS: Array<{
  id: MetricsTab
  label: string
  detail: string
  Icon: LucideIcon
}> = [
  {
    id: 'saturation',
    label: 'Saturation',
    detail: 'capacity, pressure, process load',
    Icon: Gauge,
  },
  {
    id: 'network',
    label: 'Network',
    detail: 'interfaces, ingress and egress',
    Icon: Network,
  },
  {
    id: 'sensors',
    label: 'Sensors',
    detail: 'temperature, fans, and power',
    Icon: Thermometer,
  },
  {
    id: 'runtime',
    label: 'Runtime',
    detail: 'Sentinel process health',
    Icon: ServerCog,
  },
]

function severityClass(severity: MetricSeverity): string {
  switch (severity) {
    case 'critical':
      return 'border-destructive/45 bg-destructive/10 text-destructive-foreground'
    case 'warn':
      return 'border-warning/45 bg-warning/10 text-warning-foreground'
    case 'unknown':
      return 'border-border-subtle bg-surface-elevated text-muted-foreground'
    default:
      return 'border-brand-glow/25 bg-[color-mix(in_srgb,var(--brand-glow)_7%,var(--surface-elevated))] text-primary-text'
  }
}

export function StatusPill({ severity, label }: { severity: MetricSeverity; label: string }) {
  return (
    <span
      className={cn(
        'inline-flex h-5 items-center rounded border px-1.5 text-[10px] font-medium',
        severityClass(severity),
      )}
    >
      {label}
    </span>
  )
}

export function SectionHeading({ title, detail }: { title: string; detail?: string }) {
  return (
    <div className="flex min-w-0 items-center justify-between gap-2">
      <h2 className="truncate text-[11px] font-semibold uppercase tracking-[0.08em] text-secondary-foreground">
        {title}
      </h2>
      {detail && <span className="shrink-0 text-[10px] text-secondary-foreground">{detail}</span>}
    </div>
  )
}

function MetricTitle({
  title,
  Icon,
  sampleRate,
  iconClassName = 'h-7 w-7',
}: {
  title: string
  Icon: LucideIcon
  sampleRate?: string
  iconClassName?: string
}) {
  return (
    <TooltipHelper content={metricTooltip(title, sampleRate)}>
      <span className="flex min-w-0 cursor-help items-center gap-2 rounded-sm">
        <span
          className={cn(
            'flex shrink-0 items-center justify-center rounded-md border border-border-subtle bg-surface-overlay',
            iconClassName,
          )}
          style={{ color: METRIC_ICON_COLOR }}
        >
          <Icon className="h-3.5 w-3.5" />
        </span>
        <span className="truncate text-[10px] font-semibold uppercase tracking-[0.08em] text-secondary-foreground">
          {title}
        </span>
        {sampleRate && <span className="sr-only">. Sample rate: {sampleRate}</span>}
      </span>
    </TooltipHelper>
  )
}

export function MetricPanel({
  title,
  value,
  detail,
  Icon,
  severity = 'ok',
  percent,
  trend,
  trendColor,
  trendDomain,
  formatTrendValue,
  className,
  chartClassName,
  sampleRate,
  signal,
  focused = false,
  statusLabel,
}: {
  title: string
  value: string
  detail?: string
  Icon: LucideIcon
  severity?: MetricSeverity
  percent?: number
  trend?: MetricTrendSeries
  trendColor: string
  trendDomain?: [number, number]
  formatTrendValue?: (value: number) => string
  className?: string
  chartClassName?: string
  sampleRate?: string
  signal?: MetricPostureSignal['name']
  focused?: boolean
  statusLabel?: string
}) {
  const showProgress = typeof percent === 'number' && Number.isFinite(percent)

  return (
    <div
      id={signal ? presentMetricSignal(signal).elementID : undefined}
      tabIndex={focused ? -1 : undefined}
      data-focused={focused || undefined}
      className={cn(
        'grid min-h-[156px] grid-rows-[auto_auto_1fr] overflow-hidden rounded-lg border p-3',
        severity === 'ok' ? 'border-border-subtle bg-surface-elevated' : severityClass(severity),
        focused &&
          'ring-2 ring-brand-glow ring-offset-2 ring-offset-background motion-safe:transition-shadow',
        className,
      )}
    >
      <div className="flex min-w-0 items-center justify-between gap-2">
        <MetricTitle title={title} Icon={Icon} sampleRate={sampleRate} />
        <StatusPill severity={severity} label={statusLabel ?? severity} />
      </div>
      <div className="mt-3 min-w-0">
        <p className="truncate text-[24px] font-semibold leading-none text-foreground">{value}</p>
        {detail && <p className="mt-1 text-[10px] leading-4 text-secondary-foreground">{detail}</p>}
        {showProgress && <ProgressBar percent={Math.max(0, percent)} />}
      </div>
      <div className={cn('mt-3 h-12 min-h-0 w-full', chartClassName)}>
        {trend && trend.values.length >= 2 ? (
          <Sparkline
            data={trend.values}
            timestamps={trend.timestamps}
            color={trendColor}
            domain={trendDomain}
            formatValue={
              formatTrendValue ?? ((v) => (trendDomain ? formatPercentValue(v) : `${v}`))
            }
            className="h-full w-full"
          />
        ) : (
          <div className="h-full rounded border border-dashed border-border-subtle bg-surface-overlay/50" />
        )}
      </div>
    </div>
  )
}

export function SensorGroupSection({
  signal,
  title,
  detail,
  focused,
  children,
}: {
  signal: Extract<MetricPostureSignal['name'], 'temperature' | 'fan' | 'power'>
  title: string
  detail: string
  focused: boolean
  children: ReactNode
}) {
  const target = presentMetricSignal(signal)
  return (
    <section
      id={target.elementID}
      tabIndex={focused ? -1 : undefined}
      data-focused={focused || undefined}
      className={cn(
        'grid gap-2 rounded-lg',
        focused &&
          'ring-2 ring-brand-glow ring-offset-4 ring-offset-background motion-safe:transition-shadow',
      )}
    >
      <SectionHeading title={title} detail={detail} />
      {children}
    </section>
  )
}

export function TemperatureReadingList({ sensors }: { sensors: Array<OpsTemperatureSensor> }) {
  return (
    <div
      aria-label="All temperature sensor readings"
      role="region"
      // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- scrollable region must be keyboard-focusable
      tabIndex={0}
      className="max-h-[360px] overflow-y-auto rounded-lg border border-border-subtle bg-surface-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-glow"
    >
      <ul className="divide-y divide-border-subtle">
        {sensors.map((sensor) => {
          const severity = temperatureSensorSeverity(sensor)
          return (
            <li
              key={sensor.id}
              className="flex min-h-12 items-center justify-between gap-4 px-3 py-2"
            >
              <div className="min-w-0">
                <p className="truncate text-[11px] font-semibold text-foreground">{sensor.label}</p>
                <p className="truncate text-[10px] leading-4 text-secondary-foreground">
                  {temperatureSensorDetail(sensor)}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <span className="text-[13px] font-semibold text-foreground">
                  {formatCelsius(sensor.celsius)}
                </span>
                <StatusPill severity={severity} label={sensorStatusLabel(severity)} />
              </div>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

export function MetricFocusNotice({
  signal,
  focusAt,
}: {
  signal: MetricPostureSignal['name']
  focusAt?: string
}) {
  const target = presentMetricSignal(signal)
  return (
    <section
      role="status"
      className="rounded-lg border border-brand-glow/35 bg-[color-mix(in_srgb,var(--brand-glow)_9%,var(--surface-elevated))] px-3 py-2 text-[11px] leading-4 text-secondary-foreground"
    >
      <p>
        Now handed off <strong className="text-foreground">{target.label}</strong>
        {focusAt ? (
          <>
            {' '}
            from evidence observed at <time dateTime={focusAt}>{focusAt}</time>
          </>
        ) : null}
        . This view shows current and live samples; it does not claim a historical sample at that
        time.
      </p>
    </section>
  )
}

export function MiniStat({
  label,
  value,
  sub,
  Icon,
  severity = 'ok',
  className,
  sampleRate,
}: {
  label: string
  value: string
  sub?: string
  Icon: LucideIcon
  severity?: MetricSeverity
  className?: string
  sampleRate?: string
}) {
  return (
    <div
      className={cn(
        'grid min-h-[96px] grid-cols-[28px_1fr] gap-2 rounded-lg border p-2.5',
        severity === 'ok' ? 'border-border-subtle bg-surface-elevated' : severityClass(severity),
        className,
      )}
    >
      <div className="contents">
        <div className="col-span-2">
          <MetricTitle title={label} Icon={Icon} sampleRate={sampleRate} />
        </div>
      </div>
      <div className="col-span-2 min-w-0 pl-[36px]">
        <p className="mt-1 truncate text-[14px] font-semibold text-foreground">{value}</p>
        {sub && <p className="text-[10px] leading-3 text-muted-foreground">{sub}</p>}
      </div>
    </div>
  )
}

export function PostureStat({
  label,
  value,
  sub,
  Icon,
  sampleRate,
}: {
  label: string
  value: string
  sub?: string
  Icon: LucideIcon
  sampleRate?: string
}) {
  return (
    <div className="flex min-w-0 items-center gap-2 border-t border-border-subtle pt-3 lg:border-l lg:border-t-0 lg:pl-4 lg:pt-0">
      <div className="min-w-0">
        <MetricTitle title={label} Icon={Icon} sampleRate={sampleRate} iconClassName="h-8 w-8" />
        <p className="mt-0.5 text-[18px] font-semibold leading-none text-foreground">{value}</p>
        {sub && <p className="mt-1 text-[10px] leading-3 text-secondary-foreground">{sub}</p>}
      </div>
    </div>
  )
}

export function MetricsTabButton({
  tab,
  active,
  onSelect,
}: {
  tab: (typeof METRICS_TABS)[number]
  active: boolean
  onSelect: (tab: MetricsTab) => void
}) {
  return (
    <button
      id={`metrics-tab-${tab.id}`}
      type="button"
      role="tab"
      aria-label={`${tab.label}: ${tab.detail}`}
      aria-selected={active}
      aria-controls={`metrics-panel-${tab.id}`}
      className={cn(
        'grid min-w-0 grid-cols-[28px_1fr] items-center gap-2 rounded-md border px-2.5 py-2 text-left transition-colors',
        active
          ? 'border-brand-glow/40 bg-[color-mix(in_srgb,var(--brand-glow)_12%,var(--surface-elevated))] text-foreground'
          : 'border-transparent bg-transparent text-muted-foreground hover:border-border-subtle hover:bg-surface-hover hover:text-foreground',
      )}
      onClick={() => onSelect(tab.id)}
    >
      <span
        className={cn(
          'flex h-7 w-7 items-center justify-center rounded-md border',
          active
            ? 'border-brand-glow/30 bg-brand-ink/60 text-brand-glow'
            : 'border-border-subtle bg-surface-overlay',
        )}
      >
        <tab.Icon className="h-3.5 w-3.5" />
      </span>
      <span className="min-w-0">
        <span className="block text-[11px] font-semibold uppercase tracking-[0.08em]">
          {tab.label}
        </span>
        <span className="block text-[10px] leading-3 text-muted-foreground">{tab.detail}</span>
      </span>
    </button>
  )
}

export function MetricsSkeleton() {
  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-4">
        {METRICS_HERO_SKELETON_KEYS.map((key) => (
          <div
            key={key}
            className="h-[146px] rounded-lg border border-border-subtle bg-surface-elevated motion-safe:animate-pulse"
          />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {METRICS_MINI_SKELETON_KEYS.map((key) => (
          <div
            key={key}
            className="h-[86px] rounded-lg border border-border-subtle bg-surface-elevated motion-safe:animate-pulse"
          />
        ))}
      </div>
    </div>
  )
}
