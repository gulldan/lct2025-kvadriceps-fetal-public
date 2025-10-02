import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { DEFAULT_PAPER_SPEED, PAPER_SPEED_OPTIONS, type PaperSpeed } from "../../../features/monitoring/model";

type OverlayKey = "baseline" | "accelerations" | "decelerations" | "sqi" | "events";
export type DensityMode = "comfortable" | "compact";
export type TouchProfile = "standard" | "glove";
export type FontScale = 100 | 125 | 150;

interface DisplaySettingsState {
  paperSpeed: PaperSpeed;
  overlays: Record<OverlayKey, boolean>;
  density: DensityMode;
  touchProfile: TouchProfile;
  leftHanded: boolean;
  fontScale: FontScale;
}

interface SettingsContextValue {
  settings: DisplaySettingsState;
  setPaperSpeed: (speed: PaperSpeed) => void;
  setOverlayVisibility: (key: OverlayKey, visible: boolean) => void;
  toggleOverlay: (key: OverlayKey) => void;
  setDensity: (mode: DensityMode) => void;
  setTouchProfile: (profile: TouchProfile) => void;
  setLeftHanded: (enabled: boolean) => void;
  setFontScale: (scale: FontScale) => void;
}

const STORAGE_KEY = "monitoring-display-settings";
const DEFAULT_STATE: DisplaySettingsState = {
  paperSpeed: DEFAULT_PAPER_SPEED,
  overlays: {
    baseline: true,
    accelerations: true,
    decelerations: true,
    sqi: true,
    events: true,
  },
  density: "comfortable",
  touchProfile: "standard",
  leftHanded: false,
  fontScale: 100,
};

const SettingsContext = createContext<SettingsContextValue | null>(null);

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<DisplaySettingsState>(() => loadInitialState());

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }, [state]);

  useEffect(() => {
    if (typeof document === "undefined") {
      return;
    }
    const body = document.body;
    body.classList.toggle("density-compact", state.density === "compact");
    body.classList.toggle("touch-glove", state.touchProfile === "glove");
    body.classList.toggle("left-handed", state.leftHanded);
    const html = document.documentElement;
    const scale = state.fontScale / 100;
    html.style.fontSize = `${16 * scale}px`;
  }, [state.density, state.touchProfile, state.leftHanded, state.fontScale]);

  const setPaperSpeed = useCallback((speed: PaperSpeed) => {
    setState((previous) => {
      if (previous.paperSpeed === speed) {
        return previous;
      }
      return { ...previous, paperSpeed: sanitizePaperSpeed(speed) };
    });
  }, []);

  const setOverlayVisibility = useCallback((key: OverlayKey, visible: boolean) => {
    setState((previous) => {
      if (previous.overlays[key] === visible) {
        return previous;
      }
      return {
        ...previous,
        overlays: {
          ...previous.overlays,
          [key]: visible,
        },
      };
    });
  }, []);

  const toggleOverlay = useCallback((key: OverlayKey) => {
    setState((previous) => ({
      ...previous,
      overlays: {
        ...previous.overlays,
        [key]: !previous.overlays[key],
      },
    }));
  }, []);

  const setDensity = useCallback((mode: DensityMode) => {
    setState((previous) => {
      if (previous.density === mode) {
        return previous;
      }
      return { ...previous, density: mode };
    });
  }, []);

  const setTouchProfile = useCallback((profile: TouchProfile) => {
    setState((previous) => {
      if (previous.touchProfile === profile) {
        return previous;
      }
      return { ...previous, touchProfile: profile };
    });
  }, []);

  const setLeftHanded = useCallback((enabled: boolean) => {
    setState((previous) => {
      if (previous.leftHanded === enabled) {
        return previous;
      }
      return { ...previous, leftHanded: enabled };
    });
  }, []);

  const setFontScale = useCallback((scale: FontScale) => {
    setState((previous) => {
      if (previous.fontScale === scale) {
        return previous;
      }
      return { ...previous, fontScale: scale };
    });
  }, []);

  const contextValue = useMemo<SettingsContextValue>(
    () => ({
      settings: state,
      setPaperSpeed,
      setOverlayVisibility,
      toggleOverlay,
      setDensity,
      setTouchProfile,
      setLeftHanded,
      setFontScale,
    }),
    [state, setPaperSpeed, setOverlayVisibility, toggleOverlay, setDensity, setTouchProfile, setLeftHanded, setFontScale],
  );

  return <SettingsContext.Provider value={contextValue}>{children}</SettingsContext.Provider>;
}

export function useSettings() {
  const context = useContext(SettingsContext);
  if (!context) {
    throw new Error("useSettings must be used within a SettingsProvider");
  }
  return context;
}

function loadInitialState(): DisplaySettingsState {
  if (typeof window === "undefined") {
    return DEFAULT_STATE;
  }
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (!stored) {
      return DEFAULT_STATE;
    }
    const parsed = JSON.parse(stored) as Partial<DisplaySettingsState>;
    return {
      ...DEFAULT_STATE,
      ...parsed,
      paperSpeed: sanitizePaperSpeed(parsed.paperSpeed ?? DEFAULT_STATE.paperSpeed),
      overlays: {
        ...DEFAULT_STATE.overlays,
        ...(parsed.overlays ?? {}),
      },
      density: parsed.density === "compact" ? "compact" : "comfortable",
      touchProfile: parsed.touchProfile === "glove" ? "glove" : "standard",
      leftHanded: Boolean(parsed.leftHanded),
      fontScale: sanitizeFontScale(parsed.fontScale),
    };
  } catch (error) {
    console.warn("Failed to load settings from localStorage", error);
    return DEFAULT_STATE;
  }
}

function sanitizePaperSpeed(candidate: unknown): PaperSpeed {
  return PAPER_SPEED_OPTIONS.includes(candidate as PaperSpeed)
    ? (candidate as PaperSpeed)
    : DEFAULT_PAPER_SPEED;
}

function sanitizeFontScale(candidate: unknown): FontScale {
  if (candidate === 125 || candidate === 150) {
    return candidate;
  }
  return 100;
}
