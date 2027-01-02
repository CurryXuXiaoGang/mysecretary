import type { ConfigService } from '@nestjs/config';

export function readNoteAllowedIds(config: Pick<ConfigService, 'get'>, section: string): string[] {
  return (config.get<unknown[]>(`${section}.allowed_user_ids`) ?? []).map(String);
}

/** 默认开放的笔记插件只有一个总开关：不写就是开，写了别的值都算关。交给插件的还是名单：开是 "*"，关是空 */
export function readNoteEveryoneOrNobody(config: Pick<ConfigService, 'get'>, section: string): string[] {
  return (config.get<unknown>(`${section}.enabled`) ?? true) === true ? ['*'] : [];
}
