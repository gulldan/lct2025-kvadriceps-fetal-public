import { buildStreamUrl } from "./client";
import type { AssociationId, StreamEvent } from "./contracts";

export interface StreamOptions {
  baseUrl?: string;
  retryMs?: number;
  eventSourceFactory?: (url: string) => EventSource;
  onError?: (error: unknown) => void;
}

export interface StreamConnection {
  close: () => void;
}

export function connectStream(
  associationId: AssociationId,
  onEvent: (event: StreamEvent) => void,
  options: StreamOptions = {},
): StreamConnection {
  let closed = false;
  let source: EventSource | null = null;
  const retryMs = Math.max(500, options.retryMs ?? 2000);
  const factory = options.eventSourceFactory ?? ((url: string) => new EventSource(url));

  function open() {
    if (closed) {
      return;
    }
    const url = buildStreamUrl(associationId, options.baseUrl);
    source = factory(url);
    source.onmessage = (message) => {
      try {
        const payload = JSON.parse(message.data) as StreamEvent;
        onEvent(payload);
      } catch (error) {
        options.onError?.(error);
      }
    };
    source.onerror = (event) => {
      options.onError?.(event);
      source?.close();
      if (!closed) {
        setTimeout(open, retryMs);
      }
    };
  }

  open();

  return {
    close() {
      closed = true;
      source?.close();
      source = null;
    },
  };
}
