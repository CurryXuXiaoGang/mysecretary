import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';
import { AccountPurgeService } from './account-purge.service';
import { User } from './entities/user.entity';
import { TestAccountOwnersModule } from '../test-account/test-account-owners.module';

@Module({
  imports: [TypeOrmModule.forFeature([User]), TestAccountOwnersModule],
  controllers: [UsersController],
  providers: [UsersService, AccountPurgeService],
  exports: [UsersService],
})
export class UsersModule {}
