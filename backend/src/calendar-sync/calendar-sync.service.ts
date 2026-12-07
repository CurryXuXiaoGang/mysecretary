import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CalendarSyncAck } from './entities/calendar-sync-ack.entity';

@Injectable()
export class CalendarSyncService {
  constructor(
    @InjectRepository(CalendarSyncAck)
    private readonly ackRepo: Repository<CalendarSyncAck>,
  ) {}

  async recordAck(userId: string, syncDate: string, taskCount: number, status: number): Promise<void> {
    await this.ackRepo.save(
      this.ackRepo.create({ userId, syncDate, taskCount, status }),
    );
  }
}
