import { HelpDialogShell } from '@/components/HelpDialogShell'

export default function RunbooksHelpDialog({ triggerClassName }: { triggerClassName?: string }) {
  return (
    <HelpDialogShell
      title="About Runbooks"
      description="How the Sentinel runbook system works."
      triggerClassName={triggerClassName}
    >
      <section>
        <h3 className="mb-1 font-medium text-foreground">What are Runbooks</h3>
        <p>
          Runbooks are automated sequences of steps that execute commands on the host. They codify
          routine operational procedures into repeatable workflows.
        </p>
      </section>
      <section>
        <h3 className="mb-1 font-medium text-foreground">Step Types</h3>
        <p>
          <strong className="text-foreground">command</strong> — runs a shell command and captures
          its output.
        </p>
        <p className="mt-1">
          <strong className="text-foreground">check</strong> — runs a validation command and fails
          the runbook if it exits non-zero.
        </p>
      </section>
      <section>
        <h3 className="mb-1 font-medium text-foreground">Execution</h3>
        <p>
          Steps run sequentially. Each step&apos;s output is captured and displayed in real time. A
          failing step halts the remaining sequence.
        </p>
      </section>
      <section>
        <h3 className="mb-1 font-medium text-foreground">Job History</h3>
        <p>
          Every run is recorded as a job with its status (succeeded, failed, running) and
          timestamps. Past results are available in the runbook detail view.
        </p>
      </section>
    </HelpDialogShell>
  )
}
