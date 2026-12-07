import { Logger } from '@nestjs/common';
import { EmailMessage, EmailSender } from './email-sender';

export class MockEmailSender extends EmailSender {
  private readonly logger = new Logger('MockEmail');

  async send(message: EmailMessage): Promise<void> {
    this.logger.warn(`to=${message.to} subject=${message.subject}\n${message.text}`);
  }
}
