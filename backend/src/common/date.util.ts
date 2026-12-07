const DEFAULT_TZ = 'Asia/Shanghai';

/** 返回指定时区今日日期字符串，格式 YYYY-MM-DD */
export function todayCN(tz = DEFAULT_TZ): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: tz });
}

/** 返回指定时区当前小时 (0-23) */
export function currentHourCN(tz = DEFAULT_TZ): number {
  return parseInt(new Date().toLocaleString('zh-CN', { timeZone: tz, hour: 'numeric', hour12: false }));
}

/** 把任意 Date 格式化为指定时区的 YYYY-MM-DD */
export function dateToCN(d: Date, tz = DEFAULT_TZ): string {
  return d.toLocaleDateString('en-CA', { timeZone: tz });
}
