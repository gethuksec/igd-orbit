import { useState } from 'react';
import type { ReactNode } from 'react';
import { AlertCircle, Check, Copy } from 'lucide-react';
import { toast } from 'sonner';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { formatDateTimeId } from '@/lib/utils';
import type { AuditLogEntry } from '@/services/audit-logs.service';

export interface ActivityLogDetailDialogProps {
  log: AuditLogEntry | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

function Field({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
        {label}
      </div>
      <div className="mt-0.5 text-sm break-words">{children}</div>
    </div>
  );
}

export default function ActivityLogDetailDialog({
  log,
  open,
  onOpenChange,
}: ActivityLogDetailDialogProps) {
  const [copied, setCopied] = useState(false);

  if (!log) return null;

  const statusVariant = log.success ? 'secondary' : 'destructive';
  const userPrimary =
    log.actorName || log.actorEmail || (log.actorId ? `ID: ${log.actorId}` : 'Anonymous');
  const actorRoles = Array.from(new Set((log.actorRoles || []).filter(Boolean)));

  const copyPayload = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(log.requestPayload, null, 2));
      setCopied(true);
      toast.success('Request payload copied');
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error('Failed to copy request payload');
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col p-0 gap-0 overflow-hidden">
        <DialogHeader className="sticky top-0 z-10 shrink-0 space-y-2 border-b bg-background px-6 py-4 pr-12">
          <DialogTitle className="text-base">Activity Log Detail</DialogTitle>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline" className="font-mono">
              {log.action}
            </Badge>
            <Badge
              variant={statusVariant}
              className={
                log.success
                  ? 'border-green-500/40 bg-green-500/10 text-green-700 dark:text-green-300'
                  : undefined
              }
            >
              HTTP {log.statusCode}
            </Badge>
            <span className="text-xs text-muted-foreground">
              {formatDateTimeId(log.createdAt)}
            </span>
          </div>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
          <div className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
            <Field label="User">
              <div>{userPrimary}</div>
              {log.actorEmail && log.actorName && (
                <div className="text-xs text-muted-foreground">{log.actorEmail}</div>
              )}
              {actorRoles.length > 0 && (
                <div className="mt-1 flex flex-wrap gap-1">
                  {actorRoles.map((role) => (
                    <Badge key={role} variant="secondary" className="px-2 py-0 text-[10px]">
                      {role}
                    </Badge>
                  ))}
                </div>
              )}
            </Field>

            <Field label="Module">{log.module || '-'}</Field>

            <Field label="Method & Path">
              <span className="font-mono text-xs break-all">
                {log.method} {log.path}
              </span>
            </Field>

            <Field label="Route Pattern">
              <span className="font-mono text-xs break-all">{log.routePattern || '-'}</span>
            </Field>

            <Field label="Entity ID">
              <span className="font-mono text-xs break-all">{log.entityId || '-'}</span>
            </Field>

            <Field label="IP Address">
              <span className="font-mono text-xs">{log.ipAddress || '-'}</span>
            </Field>

            <Field label="Duration">
              {log.durationMs != null ? `${log.durationMs} ms` : '-'}
            </Field>

            <Field label="User Agent">
              <span className="text-xs break-all">{log.userAgent || '-'}</span>
            </Field>
          </div>

          {log.errorMessage && (
            <>
              <Separator />
              <div className="flex gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span className="break-words">{log.errorMessage}</span>
              </div>
            </>
          )}

          {log.requestPayload != null && (
            <>
              <Separator />
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium">Request Payload</span>
                  <Button variant="outline" size="sm" className="h-7 px-2" onClick={copyPayload}>
                    {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    Copy JSON
                  </Button>
                </div>
                <pre className="mt-2 max-h-60 overflow-auto rounded-md border bg-muted/50 p-3 text-xs font-mono whitespace-pre-wrap break-all">
                  {JSON.stringify(log.requestPayload, null, 2)}
                </pre>
              </div>
            </>
          )}

          {log.queryParams != null && (
            <>
              <Separator />
              <div>
                <span className="text-sm font-medium">Query Params</span>
                <pre className="mt-2 max-h-40 overflow-auto rounded-md border bg-muted/50 p-3 text-xs font-mono whitespace-pre-wrap break-all">
                  {JSON.stringify(log.queryParams, null, 2)}
                </pre>
              </div>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
