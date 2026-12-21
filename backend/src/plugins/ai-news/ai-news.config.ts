import type { ConfigService } from '@nestjs/config';

export type AiNewsConfig = {
  source: 's3' | 'local';
  s3Bucket: string;
  s3Region: string;
  s3Prefix: string;
  localDir: string;
  minScore: number;
  count: number;
};

// 从 ConfigService 读取 ai_news.* 配置，缺失时使用以下缺省值
export function readAiNewsConfig(config: Pick<ConfigService, 'get'>): AiNewsConfig {
  return {
    source: config.get<string>('ai_news.source', 's3') as 's3' | 'local',
    s3Bucket: config.get<string>('ai_news.s3_bucket', ''),
    s3Region: config.get<string>('ai_news.s3_region', 'ap-southeast-1'),
    s3Prefix: config.get<string>('ai_news.s3_prefix', 'news-data/'),
    localDir: config.get<string>('ai_news.local_dir', ''),
    minScore: config.get<number>('ai_news.min_score', 70),
    count: config.get<number>('ai_news.count', 5),
  };
}

// source=s3 时需要桶名，source=local 时需要目录
export function isAiNewsConfigured(cfg: AiNewsConfig): boolean {
  return cfg.source === 's3' ? cfg.s3Bucket.length > 0 : cfg.localDir.length > 0;
}
