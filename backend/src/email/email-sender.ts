export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

// 抽象类同时充当 Nest 的注入令牌
export abstract class EmailSender {
  abstract send(message: EmailMessage): Promise<void>;
}
