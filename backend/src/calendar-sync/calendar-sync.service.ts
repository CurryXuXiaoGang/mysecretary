import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AnalyticsService } from '../analytics/analytics.service';
import { CalendarSyncAck } from './entities/calendar-sync-ack.entity';

@Injectable()
export class CalendarSyncService {
  constructor(
    @InjectRepository(CalendarSyncAck)
    private readonly ackRepo: Repository<CalendarSyncAck>,
    private readonly analytics: AnalyticsService,
  ) {}

  async recordAck(userId: string, syncDate: string, taskCount: number, status: number): Promise<void> {
    await this.ackRepo.save(
      this.ackRepo.create({ userId, syncDate, taskCount, status }),
    );
    void this.analytics.record(userId, 'calendar_synced', { ok: status === 1, count: taskCount });
  }
}
