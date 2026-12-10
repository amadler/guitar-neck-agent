/**
 * AG-UI protocol adapter.
 *
 * Provides an EventEncoder that converts AG-UI protocol events to SSE format
 * for the POST /api/chat/ag-ui endpoint.
 *
 * @see docs/adr/0001-adopt-agui-protocol.md
 */
import { EventEncoder } from "@ag-ui/encoder";

/**
 * Creates an EventEncoder instance for encoding AG-UI events into SSE format.
 */
export function createEventEncoder(): EventEncoder {
  return new EventEncoder();
}