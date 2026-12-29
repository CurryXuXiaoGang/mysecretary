import { BadRequestException, Body, Controller, HttpCode, Ip, Post } from '@nestjs/common';
import { Public } from '../common/decorators/public.decorator';
import { ClientErrorsService } from './client-errors.service';
import { parseReport } from './report';

@Controller('client-errors')
export class ClientErrorsController {
  constructor(private readonly service: ClientErrorsService) {}

  @Public()
  @Post()
  @HttpCode(204)
  report(@Body() body: unknown, @Ip() ip: string): void {
    const report = parseReport(body);
    if (!report) throw new BadRequestException();
    this.service.report(report, ip);
  }
}
