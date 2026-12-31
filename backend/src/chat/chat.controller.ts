import {
  Controller,
  Post,
  Get,
  Body,
  Query,
  UseGuards,
  Res,
  ForbiddenException,
  HttpException,
  Logger,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { Response } from 'express';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { ChatService } from './chat.service';
import { errorParts } from '../common/error.util';
import { User } from '../users/entities/user.entity';
import { IsOptional, IsString, MaxLength, ValidateNested } from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { CHAT_ENTRIES, ChatContextDto } from './chat-context';
import { t } from '../i18n/messages';

class SendMessageDto {
  @IsString()
  @MaxLength(500, { message: () => t('chat.tooLong') })
  content: string;

  // 1=文字, 2=语音转文字；别的值按文字算，不挡消息
  @IsOptional()
  @Transform(({ value }) => (value === 2 ? 2 : 1))
  inputType?: number;

  // 从哪个聊天框发的，只用于使用统计；不认识的当没带
  @IsOptional()
  @Transform(({ value }) => (CHAT_ENTRIES.includes(value) ? value : undefined))
  entry?: string;

  // 用户此刻正在看的日期、任务或者哪个月的复盘，或者正在回答哪个插件到点的提问；聊天页发的消息没有这个字段
  @IsOptional()
  @ValidateNested()
  @Type(() => ChatContextDto)
  context?: ChatContextDto;
}

@ApiTags('聊天')
@ApiBearerAuth()
@Controller('chat')
export class ChatController {
  private readonly logger = new Logger(ChatController.name);

  constructor(private readonly chatService: ChatService) {}

  @Post('messages')
  @ApiOperation({ summary: '发送消息（SSE 流式响应）' })
  async sendMessage(
    @CurrentUser() user: User,
    @Body() dto: SendMessageDto,
    @Res() res: Response,
  ) {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    // 每 2 秒发一次 SSE 心跳注释，防止 ngrok / 移动端 HTTP 客户端因静默超时断连
    const heartbeat = setInterval(() => { if (!res.writableEnded) res.write(': \n\n'); }, 2000);

    try {
      for await (const chunk of this.chatService.handleMessage(user, dto.content, dto.inputType || 1, dto.context, dto.entry ?? 'chat')) {
        res.write(chunk);
      }
    } catch (err) {
      if (err instanceof ForbiddenException) {
        res.write(`data: ${JSON.stringify({ type: 'error', message: err.message })}\n\n`);
      } else if (err instanceof HttpException && err.getStatus() === 402) {
        const body = err.getResponse() as any;
        const code = (typeof body === 'object' ? body.code : null) ?? 'INSUFFICIENT_CREDITS';
        res.write(`data: ${JSON.stringify({ type: 'error', code: code.toLowerCase() })}\n\n`);
      } else {
        const { message, stack } = errorParts(err);
        this.logger.error(`聊天回复失败 user=${user.id}：${message}`, stack);
        res.write(`data: ${JSON.stringify({ type: 'error', message: t('chat.llmFailed') })}\n\n`);
      }
    } finally {
      clearInterval(heartbeat);
      res.end();
    }
  }

  @Get('messages')
  @ApiOperation({ summary: '分页拉取历史消息' })
  async getMessages(
    @CurrentUser() user: User,
    @Query('before_id') beforeId: string,
    @Query('limit') limit: string,
  ) {
    return this.chatService.getHistory(user.id, beforeId, parseInt(limit) || 20);
  }
}
