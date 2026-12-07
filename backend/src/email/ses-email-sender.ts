import { ConfigService } from '@nestjs/config';
import { SESv2Client, SendEmailCommand } from '@aws-sdk/client-sesv2';
import { EmailMessage, EmailSender } from './email-sender';

type SesClientLike = Pick<SESv2Client, 'send'>;

export class SesEmailSender extends EmailSender {
  private readonly client: SesClientLike;
  private readonly from: string;

  constructor(config: ConfigService, client?: SesClientLike) {
    super();
    const region = config.get<string>('aws_ses.region');
    const from = config.get<string>('aws_ses.from_address');
    if (!region || !from) {
      throw new Error('email.provider=ses 需要配置 aws_ses.region 和 aws_ses.from_address');
    }
    this.from = from;
    this.client = client ?? new SESv2Client({ region });
  }

  async send(message: EmailMessage): Promise<void> {
    await this.client.send(
      new SendEmailCommand({
        FromEmailAddress: this.from,
        Destination: { ToAddresses: [message.to] },
        Content: {
          Simple: {
            Subject: { Data: message.subject, Charset: 'UTF-8' },
            Body: {
              Text: { Data: message.text, Charset: 'UTF-8' },
              ...(message.html && { Html: { Data: message.html, Charset: 'UTF-8' } }),
            },
          },
        },
      }),
    );
  }
}
