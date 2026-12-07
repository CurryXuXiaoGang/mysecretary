import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EmailSender } from './email-sender';
import { createEmailSender } from './email-sender.factory';

@Module({
  providers: [
    {
      provide: EmailSender,
      inject: [ConfigService],
      useFactory: createEmailSender,
    },
  ],
  exports: [EmailSender],
})
export class EmailModule {}
