// 用一段真实录音试 AWS Transcribe 的中文流式识别：看标点、首字延迟、音频结束后的等待时间。
// 用法（在 backend 目录）：node scripts/transcribe-wav.mjs <文件.pcm> [region]
// 文件要求：16kHz、单声道、16 位小端 PCM，没有文件头。用 ffmpeg 转换：
//   ffmpeg -i 录音.m4a -f s16le -ar 16000 -ac 1 录音.pcm
// 凭证走 AWS 默认凭证链（例如 AWS_PROFILE=xxx），需要 transcribe:StartStreamTranscription 权限。
import { readFileSync } from 'node:fs';
import { StartStreamTranscriptionCommand, TranscribeStreamingClient } from '@aws-sdk/client-transcribe-streaming';

const [file, region = 'ap-southeast-1'] = process.argv.slice(2);
if (!file) {
  console.error('用法：node scripts/transcribe-wav.mjs <文件.pcm> [region]');
  process.exit(1);
}

const pcm = readFileSync(file);
const CHUNK_BYTES = 3200;
const startedAt = Date.now();
let audioEndedAt = 0;
let firstTextAt = 0;
const finals = [];

async function* audio() {
  for (let i = 0; i < pcm.length; i += CHUNK_BYTES) {
    yield { AudioEvent: { AudioChunk: pcm.subarray(i, i + CHUNK_BYTES) } };
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  audioEndedAt = Date.now();
}

const client = new TranscribeStreamingClient({ region });
const output = await client.send(
  new StartStreamTranscriptionCommand({
    LanguageCode: 'zh-CN',
    MediaEncoding: 'pcm',
    MediaSampleRateHertz: 16000,
    EnablePartialResultsStabilization: true,
    PartialResultsStability: 'medium',
    AudioStream: audio(),
  }),
);

for await (const event of output.TranscriptResultStream) {
  for (const result of event.TranscriptEvent?.Transcript?.Results ?? []) {
    const text = result.Alternatives?.[0]?.Transcript ?? '';
    if (!firstTextAt && text) firstTextAt = Date.now();
    console.log(`${String(Date.now() - startedAt).padStart(6)}ms ${result.IsPartial ? '中间' : '定稿'} ${text}`);
    if (!result.IsPartial) finals.push(text);
  }
}

const full = finals.join('');
console.log(`\n全文：${full}`);
console.log(`含全角标点：${/[，。？！、；：]/.test(full) ? '是' : '否'}`);
console.log(`首字延迟：${firstTextAt ? firstTextAt - startedAt : '没有结果'} ms`);
console.log(`音频结束后到流结束：${Date.now() - audioEndedAt} ms`);
