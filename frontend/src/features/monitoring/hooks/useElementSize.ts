import { useCallback, useEffect, useRef, useState } from "react";

export interface ElementSize {
  width: number;
  height: number;
}

type ResizeObserverLike = { disconnect: () => void };

export function useElementSize<T extends HTMLElement>(): readonly [(node: T | null) => void, ElementSize] {
  const observerRef = useRef<ResizeObserverLike | null>(null);
  const [size, setSize] = useState<ElementSize>({ width: 0, height: 0 });

  const cleanup = useCallback(() => {
    observerRef.current?.disconnect();
    observerRef.current = null;
  }, []);

  const ref = useCallback((node: T | null) => {
    cleanup();
    if (!node) {
      return;
    }

    const updateSize = () => {
      setSize({ width: node.clientWidth, height: node.clientHeight });
    };

    if (typeof ResizeObserver === "undefined") {
      updateSize();
      if (typeof window !== "undefined") {
        const handleResize = () => updateSize();
        window.addEventListener("resize", handleResize);
        observerRef.current = {
          disconnect: () => window.removeEventListener("resize", handleResize),
        };
      }
      return;
    }

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) {
        return;
      }
      const { width, height } = entry.contentRect;
      setSize({ width, height });
    });

    observer.observe(node);
    observerRef.current = observer;
    updateSize();
  }, [cleanup]);

  useEffect(() => cleanup, [cleanup]);

  return [ref, size] as const;
}
