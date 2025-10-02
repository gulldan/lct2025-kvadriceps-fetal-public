import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent,
} from "react";

import {
  EVENT_DUPLICATE_THRESHOLD_SECONDS,
  EVENT_FEEDBACK_DURATION,
  HOLD_MOVEMENT_THRESHOLD_PX,
  INTERACTION_DISMISS_DELAY,
  LONG_PRESS_DURATION,
} from "../constants";
import type {
  ChartPoint,
  InteractionOrigin,
  InteractionState,
} from "../types";
import { clamp, findNearestDataPoint } from "../utils";

interface PointerTracker {
  pointerId: number | null;
  origin: InteractionOrigin | null;
  holdTimeout: number | null;
  startClientX: number | null;
  startClientY: number | null;
  lastClientX: number | null;
  lastClientY: number | null;
  pointerType: string | null;
  panActive: boolean;
}

interface PinchTracker {
  pointerId: number | null;
  origin: InteractionOrigin | null;
  startClientX: number | null;
  startClientY: number | null;
  lastClientX: number | null;
  lastClientY: number | null;
  initialDistance: number | null;
  lastDistance: number | null;
}

interface UseMonitorInteractionOptions {
  data: ChartPoint[];
  xDomain: readonly [number, number];
  fhrCanvasRef: React.RefObject<HTMLCanvasElement>;
  ucCanvasRef: React.RefObject<HTMLCanvasElement>;
  onPan: (deltaSeconds: number) => void;
  onZoom: (scaleFactor: number, anchorTime: number) => void;
}

interface UseMonitorInteractionResult {
  interaction: InteractionState | null;
  eventMarkers: readonly number[];
  eventMarked: boolean;
  markEventAtTime: (time?: number | null) => void;
  handlePointerDown: (event: ReactPointerEvent<HTMLDivElement>, origin: InteractionOrigin) => void;
  handlePointerMove: (event: ReactPointerEvent<HTMLDivElement>, origin: InteractionOrigin) => void;
  handlePointerUp: (event: ReactPointerEvent<HTMLDivElement>) => void;
  handlePointerCancel: (event: ReactPointerEvent<HTMLDivElement>) => void;
  handlePointerLeave: (event: ReactPointerEvent<HTMLDivElement>) => void;
  handleWheel: (event: ReactWheelEvent<HTMLDivElement>, origin: InteractionOrigin) => void;
}

export function useMonitorInteraction({
  data,
  xDomain,
  fhrCanvasRef,
  ucCanvasRef,
  onPan,
  onZoom,
}: UseMonitorInteractionOptions): UseMonitorInteractionResult {
  const [interaction, setInteraction] = useState<InteractionState | null>(null);
  const [eventMarkers, setEventMarkers] = useState<number[]>([]);
  const [eventMarked, setEventMarked] = useState(false);

  const pointerTrackerRef = useRef<PointerTracker>({
    pointerId: null,
    origin: null,
    holdTimeout: null,
    startClientX: null,
    startClientY: null,
    lastClientX: null,
    lastClientY: null,
    pointerType: null,
    panActive: false,
  });
  const pinchTrackerRef = useRef<PinchTracker>({
    pointerId: null,
    origin: null,
    startClientX: null,
    startClientY: null,
    lastClientX: null,
    lastClientY: null,
    initialDistance: null,
    lastDistance: null,
  });
  const interactionRef = useRef<InteractionState | null>(null);
  const interactionDismissRef = useRef<number | null>(null);
  const eventFeedbackTimeoutRef = useRef<number | null>(null);

  const getCanvasForOrigin = useCallback(
    (origin: InteractionOrigin) => (origin === "fhr" ? fhrCanvasRef.current : ucCanvasRef.current),
    [fhrCanvasRef, ucCanvasRef],
  );

  const mapClientXToTime = useCallback(
    (clientX: number, origin: InteractionOrigin) => {
      const canvas = getCanvasForOrigin(origin);
      if (!canvas) {
        return null;
      }
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0) {
        return null;
      }
      const offsetX = clamp(clientX - rect.left, 0, rect.width);
      const xProgress = rect.width === 0 ? 0 : offsetX / rect.width;
      const time = xDomain[0] + xProgress * (xDomain[1] - xDomain[0]);
      return { time, xProgress, rectWidth: rect.width } as const;
    },
    [getCanvasForOrigin, xDomain],
  );

  const setInteractionState = useCallback((next: InteractionState | null) => {
    interactionRef.current = next;
    setInteraction(next);
  }, []);

  const cancelInteractionDismiss = useCallback(() => {
    if (interactionDismissRef.current !== null) {
      window.clearTimeout(interactionDismissRef.current);
      interactionDismissRef.current = null;
    }
  }, []);

  const scheduleInteractionDismiss = useCallback(() => {
    cancelInteractionDismiss();
    interactionDismissRef.current = window.setTimeout(() => {
      interactionDismissRef.current = null;
      setInteractionState(null);
    }, INTERACTION_DISMISS_DELAY);
  }, [cancelInteractionDismiss, setInteractionState]);

  const clearPointerHold = useCallback(() => {
    const { holdTimeout } = pointerTrackerRef.current;
    if (holdTimeout !== null) {
      window.clearTimeout(holdTimeout);
      pointerTrackerRef.current.holdTimeout = null;
    }
  }, []);

  const triggerEventFeedback = useCallback(() => {
    if (eventFeedbackTimeoutRef.current !== null) {
      window.clearTimeout(eventFeedbackTimeoutRef.current);
    }
    setEventMarked(true);
    eventFeedbackTimeoutRef.current = window.setTimeout(() => {
      setEventMarked(false);
      eventFeedbackTimeoutRef.current = null;
    }, EVENT_FEEDBACK_DURATION);
  }, []);

  const markEventAtTime = useCallback(
    (time?: number | null) => {
      if (typeof time !== "number" || !Number.isFinite(time)) {
        triggerEventFeedback();
        return;
      }
      setEventMarkers((previous) => {
        const hasDuplicate = previous.some(
          (marker) => Math.abs(marker - time) < EVENT_DUPLICATE_THRESHOLD_SECONDS,
        );
        if (hasDuplicate) {
          return previous;
        }
        const nextMarkers = [...previous, time];
        nextMarkers.sort((a, b) => a - b);
        return nextMarkers;
      });
      triggerEventFeedback();
    },
    [triggerEventFeedback],
  );

  const updateInteractionFromClientX = useCallback(
    (clientX: number, origin: InteractionOrigin) => {
      if (data.length === 0) {
        return;
      }
      const mapping = mapClientXToTime(clientX, origin);
      if (!mapping) {
        return;
      }
      const nearestPoint = findNearestDataPoint(data, mapping.time);
      if (!nearestPoint) {
        return;
      }
      cancelInteractionDismiss();
      setInteractionState({
        time: nearestPoint.time,
        fetalHeartRate: nearestPoint.fetalHeartRate,
        uterineContraction: nearestPoint.uterineContraction,
        xProgress: mapping.xProgress,
      });
    },
    [cancelInteractionDismiss, data, mapClientXToTime, setInteractionState],
  );

  const handlePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>, origin: InteractionOrigin) => {
      if (event.pointerType === "mouse" && event.button !== 0) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      const tracker = pointerTrackerRef.current;
      const pinchTracker = pinchTrackerRef.current;

      clearPointerHold();

      if (
        tracker.pointerId !== null &&
        tracker.pointerId !== event.pointerId &&
        event.pointerType === "touch"
      ) {
        if (event.currentTarget.setPointerCapture) {
          event.currentTarget.setPointerCapture(event.pointerId);
        }
        pinchTracker.pointerId = event.pointerId;
        pinchTracker.origin = origin;
        pinchTracker.startClientX = event.clientX;
        pinchTracker.startClientY = event.clientY;
        pinchTracker.lastClientX = event.clientX;
        pinchTracker.lastClientY = event.clientY;
        pinchTracker.initialDistance = null;
        pinchTracker.lastDistance = null;
        tracker.panActive = false;
        setInteractionState(null);
        return;
      }

      tracker.pointerId = event.pointerId;
      tracker.origin = origin;
      tracker.pointerType = event.pointerType;
      tracker.startClientX = event.clientX;
      tracker.startClientY = event.clientY;
      tracker.lastClientX = event.clientX;
      tracker.lastClientY = event.clientY;
      tracker.panActive = false;

      if (event.currentTarget.setPointerCapture) {
        event.currentTarget.setPointerCapture(event.pointerId);
      }
      updateInteractionFromClientX(event.clientX, origin);
      tracker.holdTimeout = window.setTimeout(() => {
        tracker.holdTimeout = null;
        const activeInteraction = interactionRef.current;
        if (activeInteraction) {
          markEventAtTime(activeInteraction.time);
        }
      }, LONG_PRESS_DURATION);
    },
    [clearPointerHold, markEventAtTime, setInteractionState, updateInteractionFromClientX],
  );

  const handlePointerMove = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>, origin: InteractionOrigin) => {
      const tracker = pointerTrackerRef.current;
      const pinchTracker = pinchTrackerRef.current;
      const isPrimaryPointer = tracker.pointerId === event.pointerId;
      const isSecondaryPointer = pinchTracker.pointerId === event.pointerId;
      const pinchActive = tracker.pointerId !== null && pinchTracker.pointerId !== null;

      if (pinchActive && (isPrimaryPointer || isSecondaryPointer)) {
        if (isPrimaryPointer) {
          tracker.lastClientX = event.clientX;
          tracker.lastClientY = event.clientY;
        } else if (isSecondaryPointer) {
          pinchTracker.lastClientX = event.clientX;
          pinchTracker.lastClientY = event.clientY;
        }
        const primaryX = tracker.lastClientX ?? tracker.startClientX;
        const primaryY = tracker.lastClientY ?? tracker.startClientY;
        const secondaryX = pinchTracker.lastClientX ?? pinchTracker.startClientX;
        const secondaryY = pinchTracker.lastClientY ?? pinchTracker.startClientY;
        if (
          primaryX != null &&
          primaryY != null &&
          secondaryX != null &&
          secondaryY != null
        ) {
          const dx = primaryX - secondaryX;
          const dy = primaryY - secondaryY;
          const distance = Math.hypot(dx, dy);
          if (distance > 0) {
            if (pinchTracker.initialDistance === null) {
              pinchTracker.initialDistance = distance;
              pinchTracker.lastDistance = distance;
            } else {
              const baseDistance = pinchTracker.lastDistance ?? pinchTracker.initialDistance;
              if (baseDistance > 0) {
                const scaleFactor = baseDistance / distance;
                if (Math.abs(scaleFactor - 1) > 0.01) {
                  const centerX = (primaryX + secondaryX) / 2;
                  const zoomOrigin = tracker.origin ?? pinchTracker.origin ?? origin;
                  const mapping = mapClientXToTime(centerX, zoomOrigin);
                  const anchorTime =
                    mapping?.time ?? xDomain[0] + (xDomain[1] - xDomain[0]) / 2;
                  onZoom(scaleFactor, anchorTime);
                  pinchTracker.lastDistance = distance;
                }
              }
            }
          }
        }
        clearPointerHold();
        setInteractionState(null);
        event.preventDefault();
        return;
      }

      const isHovering = tracker.pointerId === null && event.pointerType === "mouse";
      if (!isPrimaryPointer && !isHovering) {
        return;
      }

      if (isPrimaryPointer && tracker.pointerType !== "mouse") {
        event.preventDefault();
      }

      if (isPrimaryPointer) {
        const previousClientX = tracker.lastClientX ?? event.clientX;
        tracker.lastClientX = event.clientX;
        tracker.lastClientY = event.clientY;

        if (
          tracker.startClientX !== null &&
          Math.abs(event.clientX - tracker.startClientX) > HOLD_MOVEMENT_THRESHOLD_PX
        ) {
          clearPointerHold();
        }

        const canPan =
          tracker.pointerType === "mouse" ? (event.buttons & 1) === 1 : true;

        if (!tracker.panActive && tracker.startClientX !== null && canPan) {
          const totalDelta = event.clientX - tracker.startClientX;
          if (Math.abs(totalDelta) > HOLD_MOVEMENT_THRESHOLD_PX) {
            tracker.panActive = true;
            setInteractionState(null);
          }
        }

        if (tracker.panActive) {
          const canvas = tracker.origin ? getCanvasForOrigin(tracker.origin) : null;
          if (canvas) {
            const rect = canvas.getBoundingClientRect();
            if (rect.width > 0) {
              const deltaX = event.clientX - previousClientX;
              if (deltaX !== 0) {
                const domainSpan = xDomain[1] - xDomain[0];
                if (domainSpan > 0) {
                  const deltaSeconds = (deltaX / rect.width) * domainSpan;
                  if (deltaSeconds !== 0) {
                    onPan(-deltaSeconds);
                  }
                }
              }
            }
          }
          return;
        }
      }

      updateInteractionFromClientX(event.clientX, origin);
    },
    [
      clearPointerHold,
      getCanvasForOrigin,
      mapClientXToTime,
      onPan,
      onZoom,
      setInteractionState,
      updateInteractionFromClientX,
      xDomain,
    ],
  );

  const handlePointerUp = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const tracker = pointerTrackerRef.current;
      const pinchTracker = pinchTrackerRef.current;

      if (pinchTracker.pointerId === event.pointerId) {
        if (
          event.currentTarget.releasePointerCapture &&
          event.currentTarget.hasPointerCapture?.(event.pointerId)
        ) {
          event.currentTarget.releasePointerCapture(event.pointerId);
        }
        pinchTracker.pointerId = null;
        pinchTracker.origin = null;
        pinchTracker.startClientX = null;
        pinchTracker.startClientY = null;
        pinchTracker.lastClientX = null;
        pinchTracker.lastClientY = null;
        pinchTracker.initialDistance = null;
        pinchTracker.lastDistance = null;
        return;
      }

      if (tracker.pointerId !== event.pointerId) {
        return;
      }

      if (
        event.currentTarget.releasePointerCapture &&
        event.currentTarget.hasPointerCapture?.(event.pointerId)
      ) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      if (
        pinchTracker.pointerId !== null &&
        event.currentTarget.hasPointerCapture?.(pinchTracker.pointerId)
      ) {
        event.currentTarget.releasePointerCapture(pinchTracker.pointerId);
      }

      pinchTracker.pointerId = null;
      pinchTracker.origin = null;
      pinchTracker.startClientX = null;
      pinchTracker.startClientY = null;
      pinchTracker.lastClientX = null;
      pinchTracker.lastClientY = null;
      pinchTracker.initialDistance = null;
      pinchTracker.lastDistance = null;

      tracker.pointerId = null;
      tracker.origin = null;
      tracker.startClientX = null;
      tracker.startClientY = null;
      tracker.lastClientX = null;
      tracker.lastClientY = null;
      tracker.pointerType = null;
      tracker.panActive = false;

      clearPointerHold();
      scheduleInteractionDismiss();
    },
    [clearPointerHold, scheduleInteractionDismiss],
  );

  const handlePointerCancel = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const tracker = pointerTrackerRef.current;
      const pinchTracker = pinchTrackerRef.current;

      if (pinchTracker.pointerId === event.pointerId) {
        if (
          event.currentTarget.releasePointerCapture &&
          event.currentTarget.hasPointerCapture?.(event.pointerId)
        ) {
          event.currentTarget.releasePointerCapture(event.pointerId);
        }
        pinchTracker.pointerId = null;
        pinchTracker.origin = null;
        pinchTracker.startClientX = null;
        pinchTracker.startClientY = null;
        pinchTracker.lastClientX = null;
        pinchTracker.lastClientY = null;
        pinchTracker.initialDistance = null;
        pinchTracker.lastDistance = null;
        return;
      }

      if (tracker.pointerId !== event.pointerId) {
        return;
      }

      if (
        event.currentTarget.releasePointerCapture &&
        event.currentTarget.hasPointerCapture?.(event.pointerId)
      ) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      if (
        pinchTracker.pointerId !== null &&
        event.currentTarget.hasPointerCapture?.(pinchTracker.pointerId)
      ) {
        event.currentTarget.releasePointerCapture(pinchTracker.pointerId);
      }

      pinchTracker.pointerId = null;
      pinchTracker.origin = null;
      pinchTracker.startClientX = null;
      pinchTracker.startClientY = null;
      pinchTracker.lastClientX = null;
      pinchTracker.lastClientY = null;
      pinchTracker.initialDistance = null;
      pinchTracker.lastDistance = null;

      tracker.pointerId = null;
      tracker.origin = null;
      tracker.startClientX = null;
      tracker.startClientY = null;
      tracker.lastClientX = null;
      tracker.lastClientY = null;
      tracker.pointerType = null;
      tracker.panActive = false;

      clearPointerHold();
      setInteractionState(null);
    },
    [clearPointerHold, setInteractionState],
  );

  const handlePointerLeave = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (pointerTrackerRef.current.pointerId !== null || pinchTrackerRef.current.pointerId !== null) {
        return;
      }
      if (event.pointerType === "mouse") {
        scheduleInteractionDismiss();
      }
    },
    [scheduleInteractionDismiss],
  );

  const handleWheel = useCallback(
    (event: ReactWheelEvent<HTMLDivElement>, origin: InteractionOrigin) => {
      const canvas = getCanvasForOrigin(origin);
      if (!canvas) {
        return;
      }
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0) {
        return;
      }
      const domainSpan = xDomain[1] - xDomain[0];
      if (!Number.isFinite(domainSpan) || domainSpan === 0) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      cancelInteractionDismiss();
      setInteractionState(null);

      const offsetX = clamp(event.clientX - rect.left, 0, rect.width);
      const progress = rect.width === 0 ? 0 : offsetX / rect.width;
      const anchorTime = xDomain[0] + progress * domainSpan;
      const deltaModeFactor =
        event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? rect.height : 1;
      const normalizedDelta = clamp(event.deltaY * deltaModeFactor, -240, 240);
      const rawScale = Math.exp(normalizedDelta * 0.001);
      const scaleFactor = clamp(rawScale, 0.5, 1.5);

      onZoom(scaleFactor, anchorTime);
    },
    [cancelInteractionDismiss, getCanvasForOrigin, onZoom, setInteractionState, xDomain],
  );

  useEffect(() => {
    return () => {
      clearPointerHold();
      cancelInteractionDismiss();
      if (eventFeedbackTimeoutRef.current !== null) {
        window.clearTimeout(eventFeedbackTimeoutRef.current);
      }
      pointerTrackerRef.current.pointerId = null;
      pointerTrackerRef.current.startClientX = null;
      pointerTrackerRef.current.startClientY = null;
      pointerTrackerRef.current.lastClientX = null;
      pointerTrackerRef.current.lastClientY = null;
      pointerTrackerRef.current.origin = null;
      pointerTrackerRef.current.pointerType = null;
      pointerTrackerRef.current.panActive = false;
      pinchTrackerRef.current.pointerId = null;
      pinchTrackerRef.current.origin = null;
      pinchTrackerRef.current.startClientX = null;
      pinchTrackerRef.current.startClientY = null;
      pinchTrackerRef.current.lastClientX = null;
      pinchTrackerRef.current.lastClientY = null;
      pinchTrackerRef.current.initialDistance = null;
      pinchTrackerRef.current.lastDistance = null;
    };
  }, [cancelInteractionDismiss, clearPointerHold]);

  return {
    interaction,
    eventMarkers,
    eventMarked,
    markEventAtTime,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    handlePointerCancel,
    handlePointerLeave,
    handleWheel,
  };
}
