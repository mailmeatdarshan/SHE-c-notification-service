import logger from "../config/logger";
import { buildOrderEmailMessage } from "../templates/orderEmailTemplates";
import {
  NotificationTransport,
  OrderEventType,
  OrderKafkaEvent,
} from "../types/notification-types";

const ALLOWED_ORDER_EVENTS = new Set<OrderEventType>([
  "ORDER_CREATE",
  "PAYMENT_STATUS_UPDATE",
  "ORDER_STATUS_UPDATE",
  "CONTACT_INQUIRY",
]);

/** Parse order Kafka events and send customer notifications without crashing the consumer. */
export async function handleOrderNotification(
  rawValue: string,
  transport: NotificationTransport,
): Promise<boolean> {
  let parsed: Partial<OrderKafkaEvent>;
  try {
    parsed = JSON.parse(rawValue) as Partial<OrderKafkaEvent>;
  } catch (err) {
    logger.warn("Skipping invalid JSON on order topic", {
      error: err instanceof Error ? err.message : String(err),
    });
    return false;
  }

  if (
    !parsed ||
    typeof parsed.event_type !== "string" ||
    !ALLOWED_ORDER_EVENTS.has(parsed.event_type as OrderEventType) ||
    !parsed.data ||
    typeof parsed.data !== "object"
  ) {
    logger.debug("Ignoring unrelated order event", {
      eventType: parsed?.event_type,
    });
    return false;
  }

  const event: OrderKafkaEvent = {
    event_type: parsed.event_type as OrderEventType,
    data: parsed.data,
  };

  const emailMessage = buildOrderEmailMessage(event);
  if (!emailMessage) {
    logger.debug("No customer notification required for event", {
      eventType: event.event_type,
      orderId: event.data._id,
      paymentMode: event.data.paymentMode,
      paymentStatus: event.data.paymentStatus,
    });
    return false;
  }

  try {
    await transport.send(emailMessage);
    return true;
  } catch (err) {
    logger.error("Failed to send order notification email", {
      eventType: event.event_type,
      orderId: event.data._id,
      to: emailMessage.to,
      error: err instanceof Error ? err.message : String(err),
    });
    return false;
  }
}
