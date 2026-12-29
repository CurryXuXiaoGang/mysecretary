import { Module } from '@nestjs/common';
import { webDir } from '../web-static';
import { ClientErrorsController } from './client-errors.controller';
import { ClientErrorsService } from './client-errors.service';
import { ClientErrorLimiter } from './rate-limit';
import { WebSourceMaps } from './stack';

@Module({
  controllers: [ClientErrorsController],
  providers: [
    ClientErrorsService,
    { provide: ClientErrorLimiter, useFactory: () => new ClientErrorLimiter() },
    { provide: WebSourceMaps, useFactory: () => new WebSourceMaps(webDir()) },
  ],
})
export class ClientErrorsModule {}
