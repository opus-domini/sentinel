import { useState } from 'react'
import type { ReactNode } from 'react'
import { CircleHelp } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { TooltipHelper } from '@/components/TooltipHelper'
import { cn } from '@/lib/utils'

type HelpDialogShellProps = {
  title: string
  description: string
  triggerClassName?: string
  children: ReactNode
}

export function HelpDialogShell({
  title,
  description,
  triggerClassName,
  children,
}: HelpDialogShellProps) {
  const [open, setOpen] = useState(false)

  return (
    <>
      <TooltipHelper content={title} side="right">
        <Button
          variant="ghost"
          size="icon-lg"
          className={cn(
            'w-full cursor-pointer text-secondary-foreground hover:text-foreground',
            triggerClassName,
          )}
          onClick={() => setOpen(true)}
          aria-label={title}
        >
          <CircleHelp className="size-4" />
        </Button>
      </TooltipHelper>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 text-sm leading-relaxed text-muted-foreground">{children}</div>
        </DialogContent>
      </Dialog>
    </>
  )
}
