// Messages between the Cally iframe (/cally) and the page that hosts it
// (components/FloatingChat.tsx). One message exists: "close me", sent when
// Escape is pressed while focus is inside the iframe, where the host page's
// own key listener cannot hear it.

const CLOSE = "cally:close";

/** Called in /cally. Does nothing when the page is not framed (popup window,
 *  direct visit). The target origin is this origin, so the message never
 *  reaches a foreign parent. */
export function postCallyClose(): void {
  if (typeof window === "undefined" || window.parent === window) return;
  window.parent.postMessage({ type: CLOSE }, window.location.origin);
}

/** Called in the host page: is this message the close request of our own
 *  /cally iframe? Checks origin and source window, not just the payload. */
export function isCallyCloseMessage(
  e: MessageEvent,
  origin: string,
  frame: Window | null | undefined,
): boolean {
  return e.origin === origin
    && !!frame
    && e.source === frame
    && typeof e.data === "object"
    && e.data !== null
    && (e.data as { type?: unknown }).type === CLOSE;
}
