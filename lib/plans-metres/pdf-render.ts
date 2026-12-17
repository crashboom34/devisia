export function releasePdfPage(page: { cleanup: (resetStats?: boolean) => unknown }) {
  page.cleanup(true);
}

// PDF.js yields between batches. A busy drawing may need more than one batch,
// but a stalled page or an unending stream must always release the canvas.
export async function renderWithProgress(task: {
  promise: Promise<unknown>;
  cancel: () => void;
  onContinue: unknown;
}) {
  let idle: ReturnType<typeof setTimeout>;
  let absolute: ReturnType<typeof setTimeout>;
  let stopped = false;
  const deadline = new Promise<never>((_, reject) => {
    const stop = () => {
      if (stopped) return;
      stopped = true;
      reject(new Error('Le rendu de la page a dépassé la durée autorisée. Essayez une zone plus petite.'));
      task.cancel();
    };
    absolute = setTimeout(stop, 45_000);
    idle = setTimeout(stop, 15_000);
    task.onContinue = (resume: () => void) => {
      if (stopped) return;
      clearTimeout(idle);
      idle = setTimeout(stop, 15_000);
      resume();
    };
  });
  try {
    await Promise.race([task.promise, deadline]);
  } finally {
    stopped = true;
    clearTimeout(idle!);
    clearTimeout(absolute!);
    task.onContinue = null;
  }
}
