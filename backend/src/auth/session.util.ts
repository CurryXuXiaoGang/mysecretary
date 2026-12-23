import { User } from '../users/entities/user.entity';

// token 是否已失效：没有邮箱的旧账号（测试账户本来就没有邮箱，除外）、非正常状态、或签发早于最近一次改密。
// iat 精确到秒，所以按整秒比较；与改密同一秒内签发的旧 token 不会被撤销（窗口 ≤ 1 秒）。
export function isSessionRevoked(
  user: Pick<User, 'email' | 'status' | 'passwordUpdatedAt'> & { isTest?: boolean },
  iat: number | undefined,
): boolean {
  if (!user.email && !user.isTest) return true;
  if (user.status !== 1) return true;
  if (user.passwordUpdatedAt) {
    if (iat === undefined) return true;
    return iat < Math.floor(user.passwordUpdatedAt.getTime() / 1000);
  }
  return false;
}
