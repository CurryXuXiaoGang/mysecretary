// 时机与手机端 greetings.dart 一致
export type Greeting = 'evening' | 'morning' | 'progress';
const minutesOf = (time: string) => { const [h, m] = time.split(':').map(Number); return h * 60 + m; };
// 这时候打开主页该说哪一句，没有就是 null。keys：说成了要记的几个，记在 localStorage，当天不再说
export function dueGreeting(
  now: Date, user: { morningGreetingTime: string; nightSummaryTime: string }, userId: string,
): { kind: Greeting; keys: string[] } | null {
  const minutes = now.getHours() * 60 + now.getMinutes();
  const start = minutesOf(user.morningGreetingTime);
  const end = minutesOf(user.nightSummaryTime);
  if (minutes < start) return null;
  const day = `${userId}:${now.toDateString()}`; // 当天记录按账户分开
  const said = (key: string) => localStorage.getItem(key) !== null;
  const nightKey = `night:${day}`, dayKey = `day:${day}`;
  if (said(nightKey)) return null; // 看过晚间总结的，把它改晚了也不倒回去问候
  // 过了晚间总结的时间，不再补「早上好」。设在零点以后的，当天到不了
  if (end > start && minutes >= end) return { kind: 'evening', keys: [nightKey] };
  const progressKey = `progress:${day}:${Math.floor(now.getHours() / 2)}`; // 每两小时最多一次，刚说过「早上好」的也算
  if (!said(dayKey)) return { kind: 'morning', keys: [dayKey, progressKey] };
  return said(progressKey) ? null : { kind: 'progress', keys: [progressKey] };
}
