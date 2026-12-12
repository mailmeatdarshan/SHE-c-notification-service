import { MailTransport } from "../mail";
import { NotificationTransport } from "../types/notification-types";

const transports = new Map<"mail", NotificationTransport>();

/** Lazily create and cache the requested notification transport instance. */
export const createNotificationTransport = (
  type: "mail" | "sms",
): NotificationTransport => {
  switch (type) {
    case "mail": {
      const existing = transports.get("mail");
      if (existing) {
        return existing;
      }
      const instance = new MailTransport();
      transports.set("mail", instance);
      return instance;
    }
    case "sms":
      throw new Error("SMS notification not supported");
    default:
      throw new Error(`Invalid notification type: ${String(type)}`);
  }
};
