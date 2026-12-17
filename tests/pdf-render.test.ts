import { afterEach, expect, it, vi } from 'vitest';
import { releasePdfPage, renderWithProgress } from '@/lib/plans-metres/pdf-render';

afterEach(() => vi.useRealTimers());

function job() {
  let complete!: () => void;
  const promise = new Promise<void>(resolve => { complete = resolve; });
  return {promise, complete, cancel:vi.fn(), onContinue: null as null | ((next: () => void) => void)};
}

it('laisse avancer une planche complexe tant que le rendu progresse', async () => {
  vi.useFakeTimers();
  const task = job();
  const done = renderWithProgress(task);
  const resume = vi.fn();
  await vi.advanceTimersByTimeAsync(12_000);
  task.onContinue?.(resume);
  await vi.advanceTimersByTimeAsync(12_000);
  task.complete();
  await done;
  expect(resume).toHaveBeenCalledOnce();
  expect(task.cancel).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});

it.each([false,true])('arrête le blocage ou la progression sans fin, progression = %s', async active => {
  vi.useFakeTimers();
  const task = job();
  const result = expect(renderWithProgress(task)).rejects.toThrow(/durée/);
  if (active) for (let i=0;i<4;i++) {
    await vi.advanceTimersByTimeAsync(10_000);
    task.onContinue?.(() => undefined);
  }
  await vi.advanceTimersByTimeAsync(active ? 5_000 : 15_000);
  await result;
  expect(task.cancel).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});

it('libère la page et les caches communs après chaque traitement', async () => {
  const page = { cleanup: vi.fn() };

  releasePdfPage(page);

  expect(page.cleanup).toHaveBeenCalledWith(true);
});
