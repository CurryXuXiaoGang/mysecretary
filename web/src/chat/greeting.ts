// 时机与手机端 greetings.dart 一致
export type Greeting = 'evening' | 'morning' | 'progress';
const minutesOf = (time: string) => { const [h, m] = time.split(':').map(Number); return h * 60 + m; };
export function pickGreeting(
  now: Date, user: { morningGreetingTime: string; nightSummaryTime: string },
  userId: string, skipProgress = false,
): Greeting | null {
  const minutes = now.getHours() * 60 + now.getMinutes();
  const start = minutesOf(user.morningGreetingTime);
  const end = minutesOf(user.nightSummaryTime);
  if (minutes < start) return null;
  const day = `${userId}:${now.toDateString()}`; // 当天记录按账户分开
  const once = (key: string) => {
    if (localStorage.getItem(key)) return false;
    localStorage.setItem(key, '1');
    return true;
  };
  // 过了晚间总结的时间，不再补「早上好」。设在零点以后的，当天到不了
  if (end > start && minutes >= end) return once(`night:${day}`) ? 'evening' : null;
  if (localStorage.getItem(`night:${day}`)) return null; // 看过晚间总结的，把它改晚了也不倒回去问候
  if (once(`day:${day}`)) return 'morning';
  if (skipProgress) return null;
  return once(`progress:${day}:${Math.floor(now.getHours() / 2)}`) ? 'progress' : null;
}
