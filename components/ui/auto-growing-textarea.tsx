'use client';

import * as React from 'react';

import { cn } from '@/lib/utils';
import { Textarea } from '@/components/ui/textarea';

const AutoGrowingTextarea = React.forwardRef<HTMLTextAreaElement, React.ComponentProps<typeof Textarea>>(
  ({ className, value, onInput, ...props }, forwardedRef) => {
    const internalRef = React.useRef<HTMLTextAreaElement>(null);

    const resize = React.useCallback(() => {
      const element = internalRef.current;
      if (!element) return;
      element.style.height = 'auto';
      element.style.height = `${element.scrollHeight}px`;
    }, []);

    React.useLayoutEffect(resize, [resize, value]);

    return (
      <Textarea
        {...props}
        ref={(element) => {
          internalRef.current = element;
          if (typeof forwardedRef === 'function') forwardedRef(element);
          else if (forwardedRef) forwardedRef.current = element;
        }}
        value={value}
        onInput={(event) => {
          resize();
          onInput?.(event);
        }}
        className={cn('resize-none overflow-hidden', className)}
      />
    );
  },
);

AutoGrowingTextarea.displayName = 'AutoGrowingTextarea';

export { AutoGrowingTextarea };
