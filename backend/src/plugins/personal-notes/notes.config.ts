import type { ConfigService } from '@nestjs/config';

export function readNoteAllowedIds(config: Pick<ConfigService, 'get'>, section: string): string[] {
  return (config.get<unknown[]>(`${section}.allowed_user_ids`) ?? []).map(String);
}
