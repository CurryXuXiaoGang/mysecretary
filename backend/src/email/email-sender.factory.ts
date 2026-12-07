import { ConfigService } from '@nestjs/config';
import { EmailSender } from './email-sender';
import { MockEmailSender } from './mock-email-sender';
import { SesEmailSender } from './ses-email-sender';

export function createEmailSender(config: ConfigService): EmailSender {
  const provider = config.get<string>('email.provider', 'mock');

  if (provider === 'ses') return new SesEmailSender(config);

  if (provider === 'mock') {
    if (config.get<string>('app.mode', 'production') === 'production') {
      throw new Error('生产模式（app.mode=production）下 email.provider 不能是 mock，请改为 ses');
    }
    return new MockEmailSender();
  }

  throw new Error(`未知的 email.provider：${provider}`);
}
