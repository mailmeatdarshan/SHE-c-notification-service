import config from "config";
import {
  Message,
  OrderEmailPayload,
  OrderKafkaEvent,
} from "../types/notification-types";

const STATUS_LABELS: Record<string, string> = {
  received: "Received",
  confirmed: "Confirmed",
  prepared: "Prepared",
  out_for_delivery: "Out for Delivery",
  delivered: "Delivered",
  cancelled: "Cancelled",
};

/** Escape untrusted strings before interpolating into HTML email templates. */
export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Strip CR/LF control characters to prevent email header injection. */
export function sanitizeHeaderText(value: string): string {
  return value.replace(/[\r\n]+/g, " ").trim();
}

function formatInr(amount?: number): string {
  const numeric = typeof amount === "number" && Number.isFinite(amount) ? amount : 0;
  return `₹${numeric.toLocaleString("en-IN")}`;
}

function getTrackingUrl(orderId: string): string {
  const baseUrl = config.has("frontend.clientUI")
    ? config.get<string>("frontend.clientUI")
    : "http://localhost:3000";
  const normalizedBase = baseUrl.replace(/\/+$/, "");
  return `${normalizedBase}/orders/${encodeURIComponent(orderId)}`;
}

function getCustomerDetails(data: OrderEmailPayload): {
  name: string;
  email: string;
} {
  if (data.customerId && typeof data.customerId === "object") {
    const first = data.customerId.firstName?.trim() ?? "";
    const last = data.customerId.lastName?.trim() ?? "";
    const fullName = `${first} ${last}`.trim();
    return {
      name: fullName || "Customer",
      email: data.customerId.email?.trim() ?? "",
    };
  }
  return { name: "Customer", email: "" };
}

function renderHtmlLayout(options: {
  heading: string;
  intro: string;
  orderId: string;
  data: OrderEmailPayload;
  trackingUrl: string;
}): string {
  const { heading, intro, orderId, data, trackingUrl } = options;
  const items = Array.isArray(data.cart) ? data.cart : [];

  const itemsHtml = items
    .map((item) => {
      const itemName = escapeHtml(item.name || "Product");
      const packSize = item.packSize ? ` (${escapeHtml(item.packSize)})` : "";
      const qty = typeof item.quantity === "number" ? item.quantity : 1;
      const lineTotal =
        (typeof item.price === "number" ? item.price : 0) * qty;
      return `<tr>
        <td style="padding:8px 0;border-bottom:1px solid #e5e7eb;font-size:13px;color:#111827;">${itemName}${packSize} &times; ${qty}</td>
        <td style="padding:8px 0;border-bottom:1px solid #e5e7eb;font-size:13px;color:#111827;text-align:right;font-weight:600;">${escapeHtml(formatInr(lineTotal))}</td>
      </tr>`;
    })
    .join("");

  const txRefHtml = data.paymentTransactionId
    ? `<p style="margin:4px 0;font-size:12px;color:#4b5563;"><strong>Payment Ref:</strong> ${escapeHtml(data.paymentTransactionId)}</p>`
    : "";

  const addressHtml = data.address
    ? `<p style="margin:8px 0 0;font-size:12px;color:#4b5563;"><strong>Delivery Address:</strong> ${escapeHtml(data.address)}</p>`
    : "";

  return `<!DOCTYPE html>
<html>
<body style="margin:0;padding:24px;background:#f9fafb;font-family:Arial,sans-serif;color:#111827;">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e5e7eb;border-radius:12px;padding:24px;">
    <p style="margin:0;font-size:12px;font-weight:700;letter-spacing:0.06em;color:#1773B0;text-transform:uppercase;">Shri Hari Enterprises</p>
    <h1 style="margin:8px 0 0;font-size:20px;color:#111827;">${escapeHtml(heading)}</h1>
    <p style="margin:10px 0 16px;font-size:14px;line-height:1.5;color:#374151;">${escapeHtml(intro)}</p>

    <div style="background:#f3f4f6;border-radius:8px;padding:12px 14px;margin-bottom:16px;">
      <p style="margin:0;font-size:12px;color:#4b5563;"><strong>Order ID:</strong> #${escapeHtml(orderId)}</p>
      <p style="margin:4px 0;font-size:12px;color:#4b5563;"><strong>Status:</strong> ${escapeHtml(STATUS_LABELS[data.orderStatus ?? ""] ?? data.orderStatus ?? "received")} · Payment: ${escapeHtml(data.paymentStatus ?? "pending")}</p>
      ${txRefHtml}
      ${addressHtml}
    </div>

    ${
      itemsHtml
        ? `<table style="width:100%;border-collapse:collapse;margin-bottom:14px;">${itemsHtml}</table>`
        : ""
    }

    <p style="margin:0 0 20px;font-size:15px;font-weight:700;color:#111827;text-align:right;">Total: ${escapeHtml(formatInr(data.total))}</p>

    <a href="${escapeHtml(trackingUrl)}" style="display:inline-block;background:#1773B0;color:#ffffff;text-decoration:none;font-size:13px;font-weight:700;padding:10px 18px;border-radius:6px;">Track Order</a>
  </div>
</body>
</html>`;
}

const DEFAULT_SUPPORT_EMAIL = "shriharienterprises.operations@gmail.com";

function getSupportRecipient(): string {
  const fromEnv = process.env.SUPPORT_EMAIL?.trim();
  if (fromEnv) return fromEnv;
  const fromConfig = config.has("mail.supportTo")
    ? config.get<string | null>("mail.supportTo")?.trim()
    : null;
  return fromConfig || DEFAULT_SUPPORT_EMAIL;
}

function buildContactInquiryEmailMessage(
  data: OrderEmailPayload,
): Message | null {
  const senderEmail = typeof data.email === "string" ? data.email.trim() : "";
  const subjectText =
    typeof data.subject === "string" ? data.subject.trim() : "";
  const messageText =
    typeof data.message === "string" ? data.message.trim() : "";

  if (!senderEmail || !subjectText || !messageText) {
    return null;
  }

  const fullName =
    typeof data.fullName === "string" && data.fullName.trim()
      ? data.fullName.trim()
      : "Website Visitor";
  const isUrgent = Boolean(data.isUrgent);
  const urgentTag = isUrgent ? "[URGENT] " : "";
  const inquiryId = data._id ? String(data._id).trim() : "inquiry";
  const submittedAt =
    typeof data.submittedAt === "string" && data.submittedAt.trim()
      ? data.submittedAt.trim()
      : new Date().toISOString();

  const escapedBodyHtml = escapeHtml(messageText).replace(/\r?\n/g, "<br>");
  const urgentBadgeHtml = isUrgent
    ? `<span style="display:inline-block;margin-bottom:10px;padding:4px 10px;border-radius:999px;background:#fef2f2;border:1px solid #fecaca;color:#b91c1c;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;">Urgent Request</span>`
    : "";

  const html = `<!DOCTYPE html>
<html>
<body style="margin:0;padding:24px;background:#f9fafb;font-family:Arial,sans-serif;color:#111827;">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e5e7eb;border-radius:12px;padding:24px;">
    <p style="margin:0;font-size:12px;font-weight:700;letter-spacing:0.06em;color:#18B872;text-transform:uppercase;">Shri Hari Enterprises &middot; Contact Inquiry</p>
    <div style="margin-top:10px;">${urgentBadgeHtml}</div>
    <h1 style="margin:4px 0 12px;font-size:20px;color:#111827;">${escapeHtml(subjectText)}</h1>

    <div style="background:#f3f4f6;border-radius:8px;padding:12px 14px;margin-bottom:16px;">
      <p style="margin:0;font-size:12px;color:#374151;"><strong>From:</strong> ${escapeHtml(fullName)} (&lt;${escapeHtml(senderEmail)}&gt;)</p>
      <p style="margin:4px 0 0;font-size:12px;color:#374151;"><strong>Urgent:</strong> ${isUrgent ? "Yes" : "No"} &middot; <strong>Ref:</strong> #${escapeHtml(inquiryId.slice(-8))}</p>
      <p style="margin:4px 0 0;font-size:11px;color:#6b7280;">Submitted: ${escapeHtml(submittedAt)}</p>
    </div>

    <div style="font-size:14px;line-height:1.6;color:#111827;white-space:normal;">
      ${escapedBodyHtml}
    </div>
  </div>
</body>
</html>`;

  const text = [
    `${urgentTag}New Contact Inquiry — Shri Hari Enterprises`,
    `Subject: ${subjectText}`,
    `From: ${fullName} <${senderEmail}>`,
    `Urgent: ${isUrgent ? "Yes" : "No"}`,
    `Reference: ${inquiryId}`,
    `Submitted: ${submittedAt}`,
    "",
    messageText,
  ].join("\n");

  return {
    to: getSupportRecipient(),
    replyTo: senderEmail,
    subject: sanitizeHeaderText(
      `${urgentTag}Contact Us: ${subjectText} (${fullName})`,
    ),
    text,
    html,
  };
}

/**
 * Build an email message from a Kafka event on the order topic.
 * Returns null if the event does not require sending an email (e.g. unpaid online checkout start).
 */
export function buildOrderEmailMessage(
  event: OrderKafkaEvent,
): Message | null {
  const { event_type: eventType, data } = event;

  if (eventType === "CONTACT_INQUIRY") {
    return buildContactInquiryEmailMessage(data);
  }

  const orderId = data._id ? String(data._id).trim() : "";
  const { name, email } = getCustomerDetails(data);

  if (!orderId || !email) {
    return null;
  }

  const trackingUrl = getTrackingUrl(orderId);
  const shortId = orderId.slice(-8);

  if (eventType === "ORDER_CREATE") {
    // Wait for PAYMENT_STATUS_UPDATE ("paid") before emailing online checkout orders
    if (data.paymentMode !== "cod") {
      return null;
    }

    const heading = `Order Confirmed (#${shortId})`;
    const intro = `Hi ${name}, thank you for placing your Pay on Delivery order with Shri Hari Enterprises. We have received your order for ${formatInr(data.total)}.`;
    return {
      to: email,
      subject: sanitizeHeaderText(`Order Confirmed - #${shortId} | Shri Hari Enterprises`),
      text: `${intro}\nOrder ID: ${orderId}\nDelivery Address: ${data.address ?? "N/A"}\nTrack your order: ${trackingUrl}`,
      html: renderHtmlLayout({ heading, intro, orderId, data, trackingUrl }),
    };
  }

  if (eventType === "PAYMENT_STATUS_UPDATE") {
    if (data.paymentStatus === "paid") {
      const heading = `Payment Received & Order Confirmed (#${shortId})`;
      const intro = `Hi ${name}, your payment of ${formatInr(data.total)} has been confirmed. Your Shri Hari Enterprises order is now being processed.`;
      return {
        to: email,
        subject: sanitizeHeaderText(`Payment Confirmed - Order #${shortId} | Shri Hari Enterprises`),
        text: `${intro}\nOrder ID: ${orderId}\nTransaction Reference: ${data.paymentTransactionId ?? "N/A"}\nTrack your order: ${trackingUrl}`,
        html: renderHtmlLayout({ heading, intro, orderId, data, trackingUrl }),
      };
    }

    if (data.paymentStatus === "failed") {
      const heading = `Payment Failed for Order #${shortId}`;
      const intro = `Hi ${name}, your payment attempt of ${formatInr(data.total)} did not succeed. No funds were captured, and you can retry checkout anytime.`;
      return {
        to: email,
        subject: sanitizeHeaderText(`Payment Failed - Order #${shortId} | Shri Hari Enterprises`),
        text: `${intro}\nOrder ID: ${orderId}\nView order: ${trackingUrl}`,
        html: renderHtmlLayout({ heading, intro, orderId, data, trackingUrl }),
      };
    }

    return null;
  }

  if (eventType === "ORDER_STATUS_UPDATE") {
    const statusLabel =
      STATUS_LABELS[data.orderStatus ?? ""] ??
      data.orderStatus ??
      "Updated";
    const heading = `Order ${statusLabel} (#${shortId})`;
    const intro = `Hi ${name}, the status of your Shri Hari Enterprises order #${shortId} has been updated to "${statusLabel}".`;
    return {
      to: email,
      subject: sanitizeHeaderText(`Order ${statusLabel} - #${shortId} | Shri Hari Enterprises`),
      text: `${intro}\nOrder ID: ${orderId}\nTrack live progress: ${trackingUrl}`,
      html: renderHtmlLayout({ heading, intro, orderId, data, trackingUrl }),
    };
  }

  return null;
}
