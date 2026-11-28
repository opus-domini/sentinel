import {
  Activity,
  ArrowDownToLine,
  ArrowUpFromLine,
  Database,
  Fan,
  Gauge,
  Layers3,
  Network,
  ServerCog,
  Thermometer,
  Waves,
  Zap,
} from 'lucide-react'
import type { MetricPostureSignal, OpsHostMetrics, OpsOverview } from '@/types'
import type { MetricsTrends } from '@/lib/metricsFormat'
import type { MetricsSnapshot } from '@/lib/metricsSnapshot'
import { EmptyState } from '@/components/ui/empty-state'
import {
  MetricPanel,
  MiniStat,
  SensorGroupSection,
  TemperatureReadingList,
} from '@/components/metrics/MetricPanels'
import { formatBytes, formatPercentValue } from '@/lib/format'
import {
  SAMPLE_RATE,
  SPARKLINE_COLORS,
  formatCelsius,
  formatCount,
  formatMaybeBytes,
  formatRPM,
  formatWatts,
  sensorDetail,
  sensorTrend,
  sortSensorsBySeverity,
  temperatureSensorDetail,
} from '@/lib/metricsFormat'
import {
  fanSensorSeverity,
  formatByteRate,
  percentSeverity,
  powerSensorSeverity,
  pressureSeverity,
  sensorStatusLabel,
  temperatureSensorSeverity,
} from '@/lib/metricsView'
import { cn } from '@/lib/utils'

export function SaturationTabPanel({
  metrics,
  trends,
  locale,
  focusedSignal,
}: {
  metrics: OpsHostMetrics
  trends: MetricsTrends
  locale: string
  focusedSignal?: MetricPostureSignal['name']
}) {
  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 2xl:grid-cols-3">
      <MetricPanel
        title="Load / core"
        value={metrics.loadPerCPU >= 0 ? metrics.loadPerCPU.toFixed(2) : '-'}
        detail={`1m ${metrics.loadAvg1.toFixed(2)} · 5m ${metrics.loadAvg5.toFixed(2)} · 15m ${metrics.loadAvg15.toFixed(2)} · ${metrics.cpuCount} cores`}
        Icon={Gauge}
        severity={percentSeverity(metrics.loadPerCPU * 100, 70, 100)}
        percent={metrics.loadPerCPU >= 0 ? metrics.loadPerCPU * 100 : undefined}
        trend={trends.load}
        trendColor={SPARKLINE_COLORS.loadAvg}
        formatTrendValue={(value) => value.toFixed(2)}
        className="min-h-[190px]"
        chartClassName="h-20"
        sampleRate={SAMPLE_RATE.live}
      />
      <MetricPanel
        title="Swap"
        signal="swap"
        focused={focusedSignal === 'swap'}
        value={metrics.swapTotalBytes > 0 ? formatPercentValue(metrics.swapPercent) : 'none'}
        detail={
          metrics.swapTotalBytes > 0
            ? `${formatBytes(metrics.swapUsedBytes)} used · ${formatBytes(metrics.swapTotalBytes)} total`
            : 'swap is not configured on this host'
        }
        Icon={Database}
        severity={metrics.swapTotalBytes > 0 ? percentSeverity(metrics.swapPercent, 20, 60) : 'ok'}
        percent={metrics.swapTotalBytes > 0 ? metrics.swapPercent : undefined}
        trend={metrics.swapTotalBytes > 0 ? trends.swap : undefined}
        trendColor={SPARKLINE_COLORS.swap}
        trendDomain={[0, 100]}
        className="min-h-[190px]"
        chartClassName="h-20"
        sampleRate={SAMPLE_RATE.live}
      />
      <MetricPanel
        title="Disk inodes"
        signal="inodes"
        focused={focusedSignal === 'inodes'}
        value={metrics.diskInodesTotal > 0 ? formatPercentValue(metrics.diskInodesPercent) : '-'}
        detail={
          metrics.diskInodesTotal > 0
            ? `${formatCount(metrics.diskInodesUsed, locale)} used · ${formatCount(metrics.diskInodesTotal, locale)} total`
            : 'inode usage is not reported by this filesystem'
        }
        Icon={Database}
        severity={percentSeverity(metrics.diskInodesPercent, 80, 90)}
        percent={metrics.diskInodesTotal > 0 ? metrics.diskInodesPercent : undefined}
        trend={metrics.diskInodesTotal > 0 ? trends.inodes : undefined}
        trendColor={SPARKLINE_COLORS.inodes}
        trendDomain={[0, 100]}
        className="min-h-[190px]"
        chartClassName="h-20"
        sampleRate={SAMPLE_RATE.disk}
      />
      <MetricPanel
        title="CPU pressure"
        signal="cpuPressure"
        focused={focusedSignal === 'cpuPressure'}
        value={metrics.cpuPressureAvg10 >= 0 ? metrics.cpuPressureAvg10.toFixed(2) : '-'}
        detail="Linux PSI avg10 for CPU stalls"
        Icon={Waves}
        severity={pressureSeverity(metrics.cpuPressureAvg10)}
        trend={trends.cpuPressure}
        trendColor={SPARKLINE_COLORS.pressure}
        formatTrendValue={(value) => value.toFixed(2)}
        className="min-h-[190px]"
        chartClassName="h-20"
        sampleRate={SAMPLE_RATE.pressure}
      />
      <MetricPanel
        title="Memory pressure"
        signal="memoryPressure"
        focused={focusedSignal === 'memoryPressure'}
        value={metrics.memPressureAvg10 >= 0 ? metrics.memPressureAvg10.toFixed(2) : '-'}
        detail="Linux PSI avg10 for memory stalls"
        Icon={Waves}
        severity={pressureSeverity(metrics.memPressureAvg10)}
        trend={trends.memPressure}
        trendColor={SPARKLINE_COLORS.pressure}
        formatTrendValue={(value) => value.toFixed(2)}
        className="min-h-[190px]"
        chartClassName="h-20"
        sampleRate={SAMPLE_RATE.pressure}
      />
      <MetricPanel
        title="IO pressure"
        signal="ioPressure"
        focused={focusedSignal === 'ioPressure'}
        value={metrics.ioPressureAvg10 >= 0 ? metrics.ioPressureAvg10.toFixed(2) : '-'}
        detail="Linux PSI avg10 for I/O stalls"
        Icon={Waves}
        severity={pressureSeverity(metrics.ioPressureAvg10)}
        trend={trends.ioPressure}
        trendColor={SPARKLINE_COLORS.pressure}
        formatTrendValue={(value) => value.toFixed(2)}
        className="min-h-[190px]"
        chartClassName="h-20"
        sampleRate={SAMPLE_RATE.pressure}
      />
      <MetricPanel
        title="Processes"
        value={formatCount(metrics.processCount, locale)}
        detail={`${formatCount(metrics.threadCount, locale)} threads on this host`}
        Icon={Layers3}
        trend={trends.processes}
        trendColor={SPARKLINE_COLORS.process}
        formatTrendValue={(value) => formatCount(value, locale)}
        className="min-h-[190px]"
        chartClassName="h-20"
        sampleRate={SAMPLE_RATE.process}
      />
    </div>
  )
}

export function NetworkTabPanel({
  metrics,
  trends,
  rxRate,
  txRate,
  locale,
}: {
  metrics: OpsHostMetrics
  trends: MetricsTrends
  rxRate: number
  txRate: number
  locale: string
}) {
  return (
    <div className="grid gap-3">
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
        <MetricPanel
          title="Ingress"
          value={formatByteRate(rxRate)}
          detail={`${formatMaybeBytes(metrics.netRxBytes)} received across non-loopback interfaces`}
          Icon={ArrowDownToLine}
          trend={trends.rx}
          trendColor={SPARKLINE_COLORS.networkRx}
          formatTrendValue={formatBytes}
          className="min-h-[230px]"
          chartClassName="h-28"
          sampleRate={SAMPLE_RATE.live}
        />
        <MetricPanel
          title="Egress"
          value={formatByteRate(txRate)}
          detail={`${formatMaybeBytes(metrics.netTxBytes)} sent across non-loopback interfaces`}
          Icon={ArrowUpFromLine}
          trend={trends.tx}
          trendColor={SPARKLINE_COLORS.networkTx}
          formatTrendValue={formatBytes}
          className="min-h-[230px]"
          chartClassName="h-28"
          sampleRate={SAMPLE_RATE.live}
        />
      </div>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <MiniStat
          label="Interfaces"
          value={formatCount(metrics.netInterfaces, locale)}
          sub="non-loopback devices included in RX/TX totals"
          Icon={Network}
          sampleRate={SAMPLE_RATE.live}
        />
        <MiniStat
          label="RX total"
          value={formatMaybeBytes(metrics.netRxBytes)}
          sub="cumulative bytes received since boot"
          Icon={ArrowDownToLine}
          sampleRate={SAMPLE_RATE.live}
        />
        <MiniStat
          label="TX total"
          value={formatMaybeBytes(metrics.netTxBytes)}
          sub="cumulative bytes sent since boot"
          Icon={ArrowUpFromLine}
          sampleRate={SAMPLE_RATE.live}
        />
      </div>
    </div>
  )
}

export function SensorsTabPanel({
  metrics,
  snapshots,
  timestamps,
  locale,
  focusedSignal,
}: {
  metrics: OpsHostMetrics
  snapshots: Array<MetricsSnapshot>
  timestamps: Array<number>
  locale: string
  focusedSignal?: MetricPostureSignal['name']
}) {
  const temperatureSensors = sortSensorsBySeverity(
    metrics.sensors.temperatures,
    temperatureSensorSeverity,
    (sensor) => sensor.celsius,
  )
  const primaryTemperature = temperatureSensors[0]
  const fanSensors = sortSensorsBySeverity(
    metrics.sensors.fans,
    fanSensorSeverity,
    (sensor) => sensor.rpm,
  )
  const powerSensors = sortSensorsBySeverity(
    metrics.sensors.power,
    powerSensorSeverity,
    (sensor) => sensor.watts,
  )

  return (
    <div className="grid gap-5">
      <SensorGroupSection
        signal="temperature"
        title="Temperature"
        detail={`${temperatureSensors.length} detected`}
        focused={focusedSignal === 'temperature'}
      >
        {primaryTemperature == null ? (
          <EmptyState variant="dashed">
            No compatible temperature sensors are exposed by this host.
          </EmptyState>
        ) : (
          <div
            className={cn(
              'grid gap-3',
              temperatureSensors.length > 1 && 'xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]',
            )}
          >
            <MetricPanel
              title={primaryTemperature.label}
              value={formatCelsius(primaryTemperature.celsius)}
              detail={temperatureSensorDetail(primaryTemperature)}
              Icon={Thermometer}
              severity={temperatureSensorSeverity(primaryTemperature)}
              statusLabel={sensorStatusLabel(temperatureSensorSeverity(primaryTemperature))}
              trend={sensorTrend(
                snapshots,
                timestamps,
                'sensorTemperatures',
                primaryTemperature.id,
              )}
              trendColor={SPARKLINE_COLORS.temperature}
              formatTrendValue={formatCelsius}
              className="min-h-[190px]"
              chartClassName="h-20"
              sampleRate={SAMPLE_RATE.sensors}
            />
            {temperatureSensors.length > 1 && (
              <TemperatureReadingList sensors={temperatureSensors} />
            )}
          </div>
        )}
      </SensorGroupSection>

      <SensorGroupSection
        signal="fan"
        title="Fans"
        detail={`${fanSensors.length} detected`}
        focused={focusedSignal === 'fan'}
      >
        {fanSensors.length === 0 ? (
          <EmptyState variant="dashed">
            No compatible fan tachometers are exposed by this host.
          </EmptyState>
        ) : (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 2xl:grid-cols-3">
            {fanSensors.map((sensor) => {
              const severity = fanSensorSeverity(sensor)
              return (
                <MetricPanel
                  key={sensor.id}
                  title={sensor.label}
                  value={formatRPM(sensor.rpm, locale)}
                  detail={sensorDetail(sensor.source, [
                    sensor.minRpm != null ? `min ${formatRPM(sensor.minRpm, locale)}` : '',
                    sensor.maxRpm != null ? `max ${formatRPM(sensor.maxRpm, locale)}` : '',
                    sensor.alarm === true ? 'hardware alarm active' : '',
                  ])}
                  Icon={Fan}
                  severity={severity}
                  statusLabel={sensorStatusLabel(severity)}
                  trend={sensorTrend(snapshots, timestamps, 'sensorFanRPM', sensor.id)}
                  trendColor={SPARKLINE_COLORS.fan}
                  formatTrendValue={(value) => formatRPM(value, locale)}
                  className="min-h-[190px]"
                  chartClassName="h-20"
                  sampleRate={SAMPLE_RATE.sensors}
                />
              )
            })}
          </div>
        )}
      </SensorGroupSection>

      <SensorGroupSection
        signal="power"
        title="Power"
        detail={`${powerSensors.length} detected`}
        focused={focusedSignal === 'power'}
      >
        {powerSensors.length === 0 ? (
          <EmptyState variant="dashed">
            No instantaneous or interval-derived power readings are available yet.
          </EmptyState>
        ) : (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 2xl:grid-cols-3">
            {powerSensors.map((sensor) => {
              const severity = powerSensorSeverity(sensor)
              return (
                <MetricPanel
                  key={sensor.id}
                  title={sensor.label}
                  value={formatWatts(sensor.watts)}
                  detail={sensorDetail(sensor.source, [
                    sensor.maxWatts != null ? `max ${formatWatts(sensor.maxWatts)}` : '',
                    sensor.criticalWatts != null
                      ? `critical ${formatWatts(sensor.criticalWatts)}`
                      : '',
                    sensor.capWatts != null ? `cap ${formatWatts(sensor.capWatts)}` : '',
                    sensor.alarm === true ? 'hardware alarm active' : '',
                  ])}
                  Icon={Zap}
                  severity={severity}
                  statusLabel={sensorStatusLabel(severity)}
                  trend={sensorTrend(snapshots, timestamps, 'sensorPowerWatts', sensor.id)}
                  trendColor={SPARKLINE_COLORS.power}
                  formatTrendValue={formatWatts}
                  className="min-h-[190px]"
                  chartClassName="h-20"
                  sampleRate={SAMPLE_RATE.sensors}
                />
              )
            })}
          </div>
        )}
      </SensorGroupSection>
    </div>
  )
}

export function RuntimeTabPanel({
  metrics,
  overview,
  trends,
  locale,
}: {
  metrics: OpsHostMetrics
  overview: OpsOverview | null
  trends: MetricsTrends
  locale: string
}) {
  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
      <MetricPanel
        title="Goroutines"
        value={formatCount(metrics.numGoroutines, locale)}
        detail={`Sentinel PID ${overview?.sentinel.pid ?? '-'}`}
        Icon={Activity}
        trend={trends.goroutines}
        trendColor={SPARKLINE_COLORS.goroutines}
        formatTrendValue={(value) => formatCount(value, locale)}
        className="min-h-[210px]"
        chartClassName="h-24"
        sampleRate={SAMPLE_RATE.live}
      />
      <MetricPanel
        title="Heap alloc"
        value={`${metrics.goMemAllocMB.toFixed(1)} MB`}
        detail={`${metrics.goMemSysMB.toFixed(1)} MB reserved from the Go runtime`}
        Icon={ServerCog}
        trend={trends.heap}
        trendColor={SPARKLINE_COLORS.goHeap}
        formatTrendValue={(value) => `${value.toFixed(1)} MB`}
        className="min-h-[210px]"
        chartClassName="h-24"
        sampleRate={SAMPLE_RATE.live}
      />
      <MetricPanel
        title="GC"
        value={formatCount(metrics.goNumGC, locale)}
        detail={`${metrics.goLastGcPauseMs.toFixed(2)} ms latest pause`}
        Icon={Gauge}
        trend={trends.gcPause}
        trendColor={SPARKLINE_COLORS.pressure}
        formatTrendValue={(value) => `${value.toFixed(2)} ms`}
        className="min-h-[210px]"
        chartClassName="h-24"
        sampleRate={SAMPLE_RATE.live}
      />
      <MetricPanel
        title="Host load"
        value={metrics.loadAvg1.toFixed(2)}
        detail={`${metrics.loadAvg5.toFixed(2)} / ${metrics.loadAvg15.toFixed(2)} load averages · ${metrics.cpuCount} cores`}
        Icon={Gauge}
        severity={percentSeverity(metrics.loadPerCPU * 100, 70, 100)}
        trend={trends.load}
        trendColor={SPARKLINE_COLORS.loadAvg}
        formatTrendValue={(value) => value.toFixed(2)}
        className="min-h-[210px]"
        chartClassName="h-24"
        sampleRate={SAMPLE_RATE.live}
      />
    </div>
  )
}
