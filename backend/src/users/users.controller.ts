import { Controller, Get, Patch, Delete, Body, UseGuards, HttpCode, Optional } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { UsersService, UpdateSettingsDto } from './users.service';
import { User } from './entities/user.entity';
import { toUserProfile } from './user-profile';
import { TestAccountOwners } from '../test-account/test-account-owners';

@ApiTags('用户')
@ApiBearerAuth()
@Controller('users')
export class UsersController {
  constructor(
    private readonly usersService: UsersService,
    @Optional() private readonly testAccountOwners?: TestAccountOwners,
  ) {}

  @Get('me')
  @ApiOperation({ summary: '获取当前用户信息' })
  getMe(@CurrentUser() user: User) {
    return this.profile(user);
  }

  private profile(user: User) {
    return toUserProfile(user, this.testAccountOwners?.includes(user.id) ?? false);
  }

  @Patch('me/settings')
  @ApiOperation({ summary: '更新用户设置' })
  async updateSettings(@CurrentUser() user: User, @Body() dto: UpdateSettingsDto) {
    const updated = await this.usersService.updateSettings(user.id, dto);
    return { success: true, user: this.profile(updated) };
  }

  @Get('me/habit')
  @ApiOperation({ summary: '查看助手记住的习惯' })
  async getHabit(@CurrentUser() user: User) {
    return { habit: await this.usersService.getPromptHabit(user.id) };
  }

  @Delete('me/habit')
  @HttpCode(200)
  @ApiOperation({ summary: '清除助手记住的习惯' })
  async clearHabit(@CurrentUser() user: User) {
    await this.usersService.clearPromptHabit(user.id);
    return { success: true };
  }
}
