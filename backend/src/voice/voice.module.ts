import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { User } from '../users/entities/user.entity';
import { AwsTranscribeEngine } from './aws-transcribe.engine';
import { SpeechEngine } from './speech-engine';
import { VoiceAuth } from './voice-auth';
import { VoiceGateway } from './voice.gateway';

@Module({
  imports: [AuthModule, TypeOrmModule.forFeature([User])],
  providers: [
    VoiceAuth,
    VoiceGateway,
    {
      provide: SpeechEngine,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => new AwsTranscribeEngine(config),
    },
  ],
})
export class VoiceModule {}
