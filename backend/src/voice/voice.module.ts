import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AwsTranscribeEngine } from './aws-transcribe.engine';
import { SpeechEngine } from './speech-engine';
import { VoiceAuth } from './voice-auth';
import { VoiceGateway } from './voice.gateway';

@Module({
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
