import { Controller, Post, Body, UseGuards } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { CalendarSyncService } from './calendar-sync.service';
import { User } from '../users/entities/user.entity';
import { IsString, IsNumber, IsIn } from 'class-validator';

class CalendarSyncAckDto {
  @IsString()
  syncDate: string;

  @IsNumber()
  taskCount: number;

  @IsIn([1, 2])
  status: number;
}

@ApiTags('日历同步')
@ApiBearerAuth()
@Controller('calendar-sync')
export class CalendarSyncController {
  constructor(private readonly calendarSyncService: CalendarSyncService) {}

  @Post('ack')
  @ApiOperation({ summary: '客户端完成本地日历写入后回调确认' })
  async ack(@CurrentUser() user: User, @Body() dto: CalendarSyncAckDto) {
    await this.calendarSyncService.recordAck(user.id, dto.syncDate, dto.taskCount, dto.status);
    return { success: true };
  }
}
