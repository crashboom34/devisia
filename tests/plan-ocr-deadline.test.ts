import { afterEach, describe, expect, it, vi } from 'vitest';
import { runWithOcrDeadline } from '@/lib/plans-metres/ocr';

afterEach(() => {
  vi.useRealTimers();
});

describe('bounded browser OCR lifecycle', () => {
  it('terminates an initialized worker when initialization or recognition exceeds the shared deadline', async () => {
    vi.useFakeTimers();
    const worker = { terminate: vi.fn(async () => undefined) };
    const pending = runWithOcrDeadline(Promise.resolve(worker), () => new Promise<never>(() => undefined), 50);
    const rejected = expect(pending).rejects.toThrow('dépassé 0 secondes');
    await vi.advanceTimersByTimeAsync(50);
    await rejected;
    expect(worker.terminate).toHaveBeenCalledTimes(1);
  });

  it('terminates a worker that resolves after timeout and consumes a later creation rejection', async () => {
    vi.useFakeTimers();
    let resolveWorker!: (worker: { terminate: () => Promise<void> }) => void;
    const lateWorker = { terminate: vi.fn(async () => undefined) };
    const workerPromise = new Promise<{ terminate: () => Promise<void> }>((resolve) => { resolveWorker = resolve; });
    const pending = runWithOcrDeadline(workerPromise, async () => 'unused', 50);
    const rejected = expect(pending).rejects.toThrow('dépassé 0 secondes');
    await vi.advanceTimersByTimeAsync(50);
    await rejected;
    resolveWorker(lateWorker);
    await vi.runAllTimersAsync();
    expect(lateWorker.terminate).toHaveBeenCalledTimes(1);

    let rejectWorker!: (error: Error) => void;
    const lateRejection = new Promise<{ terminate: () => Promise<void> }>((_resolve, reject) => { rejectWorker = reject; });
    const rejectedCreation = runWithOcrDeadline(lateRejection, async () => 'unused', 50);
    const timeoutRejection = expect(rejectedCreation).rejects.toThrow('dépassé 0 secondes');
    await vi.advanceTimersByTimeAsync(50);
    await timeoutRejection;
    rejectWorker(new Error('late worker creation failure'));
    await Promise.resolve();
  });
});
