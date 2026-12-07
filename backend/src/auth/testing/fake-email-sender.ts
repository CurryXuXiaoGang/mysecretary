import { EmailMessage, EmailSender } from '../../email/email-sender';

export class FakeEmailSender extends EmailSender {
  sent: EmailMessage[] = [];
  failNext = false;

  async send(message: EmailMessage): Promise<void> {
    if (this.failNext) {
      this.failNext = false;
      throw new Error('provider down');
    }
    this.sent.push(message);
  }

  lastCode(): string {
    return this.sent[this.sent.length - 1].text.match(/\d{6}/)![0];
  }
}
