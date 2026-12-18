import config from "config";
import nodemailer, { Transporter } from "nodemailer";
import logger from "./config/logger";
import { sanitizeHeaderText } from "./templates/orderEmailTemplates";
import { Message, NotificationTransport } from "./types/notification-types";

const EMAIL_REGEX = /^[^\s@<>()[\]\\,;:\s@"]+@[^\s@<>()[\]\\,;:\s@"]+\.[^\s@<>()[\]\\,;:\s@"]{2,}$/;

/** Validate email format and reject CR/LF characters to block header injection. */
export function isValidEmailAddress(email: string): boolean {
  if (!email || /[\r\n]/.test(email)) {
    return false;
  }
  return EMAIL_REGEX.test(email.trim());
}

interface MailConfig {
  host: string;
  port: number;
  from: string;
  user: string;
  pass: string;
}

function readMailConfig(): MailConfig {
  const host = (
    process.env.MAIL_HOST ||
    (config.has("mail.host") ? config.get<string | null>("mail.host") : null) ||
    ""
  ).trim();

  const rawPort =
    process.env.MAIL_PORT ||
    (config.has("mail.port") ? config.get<number | string | null>("mail.port") : null) ||
    587;
  const port = Number(rawPort);

  const from = (
    process.env.MAIL_FROM ||
    (config.has("mail.from") ? config.get<string | null>("mail.from") : null) ||
    ""
  ).trim();

  const user = (
    process.env.MAIL_USER ||
    (config.has("mail.auth.user")
      ? config.get<string | null>("mail.auth.user")
      : null) ||
    ""
  ).trim();

  const pass = (
    process.env.MAIL_PASS ||
    (config.has("mail.auth.pass")
      ? config.get<string | null>("mail.auth.pass")
      : null) ||
    ""
  ).trim();

  if (!host || !Number.isInteger(port) || port <= 0 || !from || !user || !pass) {
    throw new Error(
      "Mail transport is not fully configured (requires mail.host, mail.port, mail.from, mail.auth.user, mail.auth.pass)",
    );
  }

  return { host, port, from, user, pass };
}

export class MailTransport implements NotificationTransport {
  private transporter: Transporter | null = null;
  private cachedFrom: string | null = null;

  private getTransporter(): { transporter: Transporter; from: string } {
    if (!this.transporter || !this.cachedFrom) {
      const cfg = readMailConfig();
      this.cachedFrom = cfg.from;
      this.transporter = nodemailer.createTransport({
        host: cfg.host,
        port: cfg.port,
        secure: cfg.port === 465,
        auth: {
          user: cfg.user,
          pass: cfg.pass,
        },
      });
    }

    return { transporter: this.transporter, from: this.cachedFrom };
  }

  async send(message: Message): Promise<void> {
    const recipient = message.to.trim();
    if (!isValidEmailAddress(recipient)) {
      throw new Error(`Invalid recipient email address: "${recipient}"`);
    }

    const replyTo =
      typeof message.replyTo === "string" && isValidEmailAddress(message.replyTo)
        ? sanitizeHeaderText(message.replyTo.trim())
        : undefined;

    const { transporter, from } = this.getTransporter();
    const info = await transporter.sendMail({
      from,
      to: recipient,
      ...(replyTo ? { replyTo } : {}),
      subject: sanitizeHeaderText(message.subject),
      text: message.text,
      html: message.html,
    });

    const previewUrl = nodemailer.getTestMessageUrl(info);
    logger.info("Notification email sent", {
      messageId: info.messageId,
      to: recipient,
      subject: message.subject,
      ...(previewUrl ? { previewUrl } : {}),
    });
  }
}
