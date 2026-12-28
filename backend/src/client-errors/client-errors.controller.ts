import { Body, Controller, HttpCode, Ip, Post } from '@nestjs/common';
import { Public } from '../common/decorators/public.decorator';
import { ClientErrorDto } from './client-errors.dto';
import { ClientErrorsService } from './client-errors.service';

@Controller('client-errors')
export class ClientErrorsController {
  constructor(private readonly service: ClientErrorsService) {}

  @Public()
  @Post()
  @HttpCode(204)
  report(@Body() dto: ClientErrorDto, @Ip() ip: string): void {
    this.service.report(dto, ip);
  }
}
