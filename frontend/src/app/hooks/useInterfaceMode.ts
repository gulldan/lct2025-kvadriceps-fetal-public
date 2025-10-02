import { useCallback, useState } from "react";
import type { InterfaceMode } from "../../shared/types";

const DEFAULT_MODE: InterfaceMode = "clinical";

export function useInterfaceMode(initialMode: InterfaceMode = DEFAULT_MODE) {
  const [mode, setMode] = useState<InterfaceMode>(initialMode);

  const toggleMode = useCallback(() => {
    setMode((previous) => (previous === "clinical" ? "patient" : "clinical"));
  }, []);

  return {
    mode,
    setMode,
    toggleMode,
  };
}
