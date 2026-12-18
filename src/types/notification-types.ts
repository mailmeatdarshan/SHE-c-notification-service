export interface Message {
  to: string;
  replyTo?: string;
  subject: string;
  text: string;
  html?: string;
}

export interface NotificationTransport {
  send(message: Message): Promise<void>;
}

export type OrderEventType =
  | "ORDER_CREATE"
  | "PAYMENT_STATUS_UPDATE"
  | "ORDER_STATUS_UPDATE"
  | "CONTACT_INQUIRY";

export interface OrderEmailCustomer {
  _id?: string;
  firstName?: string;
  lastName?: string;
  email?: string;
}

export interface OrderEmailItem {
  productId?: string;
  name?: string;
  packSize?: string;
  price?: number;
  quantity?: number;
}

export interface OrderEmailPayload {
  _id?: string;
  userId?: string;
  customerId?: OrderEmailCustomer | string | null;
  cart?: OrderEmailItem[];
  address?: string;
  comment?: string;
  paymentMode?: string;
  shippingMethod?: string;
  couponCode?: string;
  subtotal?: number;
  discountTotal?: number;
  deliveryCharges?: number;
  taxes?: number;
  total?: number;
  paymentStatus?: string;
  paymentId?: string | null;
  paymentTransactionId?: string | null;
  orderStatus?: string;
  fullName?: string;
  email?: string;
  subject?: string;
  message?: string;
  isUrgent?: boolean;
  submittedAt?: string;
}

export interface OrderKafkaEvent {
  event_type: OrderEventType;
  data: OrderEmailPayload;
}
