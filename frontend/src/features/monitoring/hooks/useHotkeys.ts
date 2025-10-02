import { type DependencyList, useEffect } from "react";

type HotkeyCallback = () => void;

export type HotkeyBindings = Partial<Record<string, HotkeyCallback>>;

const interactiveTags = new Set(["input", "textarea", "select"]);

function normalizeKey(event: KeyboardEvent): string {
  if (event.key.startsWith("Arrow")) {
    return event.key;
  }
  return event.key.toLowerCase();
}

export function useHotkeys(bindings: HotkeyBindings, dependencies: DependencyList = []): void {
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.metaKey || event.ctrlKey || event.altKey) {
        return;
      }

      const target = event.target as HTMLElement | null;
      if (target) {
        const tagName = target.tagName.toLowerCase();
        const isContentEditable = target.getAttribute("contenteditable") === "true";
        if (interactiveTags.has(tagName) || isContentEditable) {
          return;
        }
      }

      const key = normalizeKey(event);
      const handler = bindings[key];
      if (handler) {
        event.preventDefault();
        handler();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [bindings, ...dependencies]);
}
