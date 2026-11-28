import { HelpDialogShell } from '@/components/HelpDialogShell'

export default function MetricsHelpDialog({ triggerClassName }: { triggerClassName?: string }) {
  return (
    <HelpDialogShell
      title="About Metrics"
      description="How the Sentinel metrics dashboard works."
      triggerClassName={triggerClassName}
    >
      <section>
        <h3 className="mb-1 font-medium text-foreground">System Metrics</h3>
        <p>
          CPU, memory, swap, disk, inode, network, process, uptime, load, and pressure signals are
          collected from the host operating system.
        </p>
      </section>
      <section>
        <h3 className="mb-1 font-medium text-foreground">Hardware Sensors</h3>
        <p>
          Temperature, fan, and power readings are collected on a best-effort basis. Missing
          readings stay unavailable, and only hardware-provided thresholds or alarms affect host
          posture.
        </p>
      </section>
      <section>
        <h3 className="mb-1 font-medium text-foreground">Runtime Metrics</h3>
        <p>
          Go runtime statistics include goroutine count, heap allocation, runtime memory, GC count,
          and the latest GC pause for the Sentinel process.
        </p>
      </section>
      <section>
        <h3 className="mb-1 font-medium text-foreground">Live Updates</h3>
        <p>
          Metrics are pushed from the server every 2 seconds over WebSocket. No manual refresh is
          needed while connected.
        </p>
      </section>
      <section>
        <h3 className="mb-1 font-medium text-foreground">Data Source</h3>
        <p>
          All metrics are collected locally by the Sentinel backend. No external monitoring agents
          or services are required.
        </p>
      </section>
    </HelpDialogShell>
  )
}
