import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface VideoSaveStatusProps {
  /** The full video upload (S-2): resolves to its storage path, or null on failure. */
  upload: Promise<string | null>;
  /** Uploads the same video again; the caller passes the new upload in. */
  onRetry: () => void;
}

type SaveState = 'saving' | 'saved' | 'failed';

/**
 * One line above the assessment saying whether the full video was saved
 * (S-2 note 5.1: a plain error with a retry, no silent failure). When a
 * retry replaces the upload, the old upload's result is ignored.
 */
export function VideoSaveStatus({ upload, onRetry }: VideoSaveStatusProps) {
  const [state, setState] = useState<SaveState>('saving');

  useEffect(() => {
    let current = true;
    setState('saving');
    upload.then(
      (path) => {
        if (current) setState(path ? 'saved' : 'failed');
      },
      () => {
        if (current) setState('failed');
      },
    );
    return () => {
      current = false;
    };
  }, [upload]);

  if (state === 'saving') {
    return (
      <div role="status" className="flex items-center gap-2 px-6 pt-4 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
        Saving your video…
      </div>
    );
  }

  if (state === 'saved') {
    return (
      <div role="status" className="flex items-center gap-2 px-6 pt-4 text-sm text-muted-foreground">
        <CheckCircle2 className="h-4 w-4 text-green-600" />
        Video saved.
      </div>
    );
  }

  return (
    <div
      role="alert"
      className="mx-6 mt-4 flex flex-wrap items-center gap-3 rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm"
    >
      <AlertTriangle className="h-4 w-4 shrink-0 text-destructive" />
      <span className="flex-1">
        We couldn't save your video. Your assessment is not affected.
      </span>
      <Button size="sm" variant="outline" onClick={onRetry} className="gap-2">
        <RotateCcw className="h-4 w-4" />
        Retry
      </Button>
    </div>
  );
}
