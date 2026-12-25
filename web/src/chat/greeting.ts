// 时机与手机端 chat_page.dart 一致
export type Greeting = 'evening' | 'morning' | 'progress';
export function pickGreeting(
  now: Date, user: { morningGreetingTime: string; nightSummaryTime: string },
  userId: string, skipProgress = false,
): Greeting | null {
  const [mh, mm] = user.morningGreetingTime.split(':').map(Number);
  const nightH = Number(user.nightSummaryTime.split(':')[0]);
  const minutes = now.getHours() * 60 + now.getMinutes();
  if (minutes < mh * 60 + mm) return null;
  const day = `${userId}:${now.toDateString()}`; // 当天记录按账户分开
  const once = (key: string) => {
    if (localStorage.getItem(key)) return false;
    localStorage.setItem(key, '1');
    return true;
  };
  if (minutes >= nightH * 60 && once(`night:${day}`)) return 'evening';
  if (once(`day:${day}`)) return 'morning';
  if (skipProgress || localStorage.getItem(`night:${day}`)) return null;
  return once(`progress:${day}:${Math.floor(now.getHours() / 2)}`) ? 'progress' : null;
}
