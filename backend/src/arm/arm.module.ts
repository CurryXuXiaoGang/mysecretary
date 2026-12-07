import { Module } from '@nestjs/common';
import { ArmService } from './arm.service';

@Module({
  providers: [ArmService],
  exports: [ArmService],
})
export class ArmModule {}
