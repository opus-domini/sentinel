import type { OpsHostMetrics, OpsTemperatureSensor } from '@/types'
import type { MetricsSnapshot, NumericMetricKey } from '@/lib/metricsSnapshot'
import type { MetricSeverity } from '@/lib/metricsView'
import { formatBytes, formatInteger } from '@/lib/format'

export const SPARKLINE_COLORS = {
  cpu: 'var(--chart-cpu)',
  memory: 'var(--chart-memory)',
  disk: 'var(--chart-disk)',
  loadAvg: 'var(--chart-load)',
  swap: 'var(--chart-swap)',
  inodes: 'var(--chart-inodes)',
  networkRx: 'var(--chart-network-rx)',
  networkTx: 'var(--chart-network-tx)',
  pressure: 'var(--chart-pressure)',
  process: 'var(--chart-process)',
  goroutines: 'var(--chart-goroutines)',
  goHeap: 'var(--chart-go-heap)',
  temperature: 'var(--chart-temperature)',
  fan: 'var(--chart-fan)',
  power: 'var(--chart-power)',
} as const

export const SAMPLE_RATE = {
  live: '~2s',
  disk: '~10s',
  process: '~10s',
  pressure: '~10s',
  uptime: '~30s',
  sensors: '~10s',
} as const

export type MetricTrendSeries = {
  values: Array<number>
  timestamps: Array<number>
}

export type MetricsTrends = {
  cpu: MetricTrendSeries
  memory: MetricTrendSeries
  disk: MetricTrendSeries
  load: MetricTrendSeries
  swap: MetricTrendSeries
  inodes: MetricTrendSeries
  rx: MetricTrendSeries
  tx: MetricTrendSeries
  processes: MetricTrendSeries
  threads: MetricTrendSeries
  cpuPressure: MetricTrendSeries
  memPressure: MetricTrendSeries
  ioPressure: MetricTrendSeries
  goroutines: MetricTrendSeries
  heap: MetricTrendSeries
  goSys: MetricTrendSeries
  gcPause: MetricTrendSeries
}

export type SensorSnapshotKey = 'sensorTemperatures' | 'sensorFanRPM' | 'sensorPowerWatts'

export type MetricsFooterSummaryParams = {
  overviewError: string
  metricsError: string
  overviewLoading: boolean
  metricsLoading: boolean
}

const round1 = (n: number) => Math.round(n * 10) / 10
const round2 = (n: number) => Math.round(n * 100) / 100

export function metricTooltip(title: string, sampleRate?: string): string {
  if (sampleRate == null || sampleRate.trim() === '') {
    return title
  }
  return `${title}\nSample rate: ${sampleRate}`
}

export function toMetricsSnapshot(m: OpsHostMetrics): MetricsSnapshot {
  return {
    cpuPercent: round1(m.cpuPercent),
    memPercent: round1(m.memPercent),
    diskPercent: round1(m.diskPercent),
    diskInodesPercent: round1(m.diskInodesPercent),
    swapPercent: round1(m.swapPercent),
    loadAvg1: round2(m.loadAvg1),
    loadPerCPU: round2(m.loadPerCPU),
    netRxBytes: m.netRxBytes,
    netTxBytes: m.netTxBytes,
    processCount: m.processCount,
    threadCount: m.threadCount,
    cpuPressureAvg10: round2(m.cpuPressureAvg10),
    memPressureAvg10: round2(m.memPressureAvg10),
    ioPressureAvg10: round2(m.ioPressureAvg10),
    numGoroutines: m.numGoroutines,
    goMemAllocMB: round1(m.goMemAllocMB),
    goMemSysMB: round1(m.goMemSysMB),
    goLastGcPauseMs: round2(m.goLastGcPauseMs),
    sensorTemperatures: Object.fromEntries(
      m.sensors.temperatures.map((sensor) => [sensor.id, round1(sensor.celsius)]),
    ),
    sensorFanRPM: Object.fromEntries(m.sensors.fans.map((sensor) => [sensor.id, sensor.rpm])),
    sensorPowerWatts: Object.fromEntries(
      m.sensors.power.map((sensor) => [sensor.id, round2(sensor.watts)]),
    ),
  }
}

export function formatBootTime(value: string, timezone = '', locale = ''): string {
  const parsed = Date.parse(value)
  if (Number.isNaN(parsed)) return '-'
  try {
    return new Intl.DateTimeFormat(locale || undefined, {
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: timezone || undefined,
    }).format(new Date(parsed))
  } catch {
    return new Date(parsed).toLocaleString()
  }
}

export function formatCount(value: number, locale = ''): string {
  if (!Number.isFinite(value) || value <= 0) return '-'
  return formatInteger(value, locale)
}

export function formatMaybeBytes(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '-'
  return formatBytes(value)
}

export function trendFor(
  snapshots: Array<MetricsSnapshot>,
  timestamps: Array<number>,
  key: NumericMetricKey,
  { min = Number.NEGATIVE_INFINITY }: { min?: number } = {},
): MetricTrendSeries {
  const values: Array<number> = []
  const filteredTimestamps: Array<number> = []
  snapshots.forEach((snapshot, index) => {
    const value = snapshot[key]
    if (!Number.isFinite(value) || value < min) return
    values.push(value)
    filteredTimestamps.push(timestamps[index])
  })
  return { values, timestamps: filteredTimestamps }
}

export function buildMetricsTrends(
  snapshots: Array<MetricsSnapshot>,
  timestamps: Array<number>,
): MetricsTrends {
  return {
    cpu: trendFor(snapshots, timestamps, 'cpuPercent', { min: 0 }),
    memory: trendFor(snapshots, timestamps, 'memPercent', { min: 0 }),
    disk: trendFor(snapshots, timestamps, 'diskPercent', { min: 0 }),
    load: trendFor(snapshots, timestamps, 'loadAvg1', { min: 0 }),
    swap: trendFor(snapshots, timestamps, 'swapPercent', { min: 0 }),
    inodes: trendFor(snapshots, timestamps, 'diskInodesPercent', { min: 0 }),
    rx: trendFor(snapshots, timestamps, 'netRxBytes', { min: 0 }),
    tx: trendFor(snapshots, timestamps, 'netTxBytes', { min: 0 }),
    processes: trendFor(snapshots, timestamps, 'processCount', { min: 0 }),
    threads: trendFor(snapshots, timestamps, 'threadCount', { min: 0 }),
    cpuPressure: trendFor(snapshots, timestamps, 'cpuPressureAvg10', { min: 0 }),
    memPressure: trendFor(snapshots, timestamps, 'memPressureAvg10', { min: 0 }),
    ioPressure: trendFor(snapshots, timestamps, 'ioPressureAvg10', { min: 0 }),
    goroutines: trendFor(snapshots, timestamps, 'numGoroutines', { min: 0 }),
    heap: trendFor(snapshots, timestamps, 'goMemAllocMB', { min: 0 }),
    goSys: trendFor(snapshots, timestamps, 'goMemSysMB', { min: 0 }),
    gcPause: trendFor(snapshots, timestamps, 'goLastGcPauseMs', { min: 0 }),
  }
}

export function sensorTrend(
  snapshots: Array<MetricsSnapshot>,
  timestamps: Array<number>,
  key: SensorSnapshotKey,
  id: string,
): MetricTrendSeries {
  const values: Array<number> = []
  const filteredTimestamps: Array<number> = []
  snapshots.forEach((snapshot, index) => {
    const value = snapshot[key][id]
    if (!Number.isFinite(value)) return
    values.push(value)
    filteredTimestamps.push(timestamps[index])
  })
  return { values, timestamps: filteredTimestamps }
}

export function formatCelsius(value: number): string {
  if (!Number.isFinite(value)) return '-'
  return `${value.toFixed(1)} °C`
}

export function formatRPM(value: number, locale = ''): string {
  if (!Number.isFinite(value) || value < 0) return '-'
  return `${formatInteger(Math.round(value), locale)} RPM`
}

export function formatWatts(value: number): string {
  if (!Number.isFinite(value) || value < 0) return '-'
  return `${value < 10 ? value.toFixed(2) : value.toFixed(1)} W`
}

export function sensorDetail(source: string, thresholds: Array<string>): string {
  return [source, ...thresholds].filter((value) => value.trim() !== '').join(' · ')
}

function severityRank(severity: MetricSeverity): number {
  switch (severity) {
    case 'critical':
      return 3
    case 'warn':
      return 2
    case 'ok':
      return 1
    default:
      return 0
  }
}

export function sortSensorsBySeverity<T extends { id: string; label: string }>(
  sensors: Array<T>,
  severity: (sensor: T) => MetricSeverity,
  reading: (sensor: T) => number,
): Array<T> {
  return [...sensors].sort((left, right) => {
    const severityDelta = severityRank(severity(right)) - severityRank(severity(left))
    if (severityDelta !== 0) return severityDelta
    const readingDelta = reading(right) - reading(left)
    if (readingDelta !== 0) return readingDelta
    const labelDelta = left.label.localeCompare(right.label)
    return labelDelta !== 0 ? labelDelta : left.id.localeCompare(right.id)
  })
}

export function temperatureSensorDetail(sensor: OpsTemperatureSensor): string {
  return sensorDetail(sensor.source, [
    sensor.maxCelsius != null ? `max ${formatCelsius(sensor.maxCelsius)}` : '',
    sensor.criticalCelsius != null ? `critical ${formatCelsius(sensor.criticalCelsius)}` : '',
    sensor.alarm === true ? 'hardware alarm active' : '',
  ])
}

export function buildMetricsFooterSummary({
  overviewError,
  metricsError,
  overviewLoading,
  metricsLoading,
}: MetricsFooterSummaryParams): string {
  if (overviewError.trim() !== '') {
    return overviewError
  }
  if (metricsError.trim() !== '') {
    return metricsError
  }
  if (overviewLoading || metricsLoading) {
    return 'Loading metrics...'
  }
  return 'Metrics ready'
}
