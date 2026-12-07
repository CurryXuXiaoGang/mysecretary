import { Module } from '@nestjs/common';
import { RobotService } from './robot.service';

@Module({
  providers: [RobotService],
  exports: [RobotService],
})
export class RobotModule {}
