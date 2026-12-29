import { sendUsage, testMode } from '../api';
import { UsageTracker } from './tracker';
import { usage } from './usage';

export function startUsage(): void {
  try {
    usage.tracker = new UsageTracker({ send: sendUsage, blocked: testMode.on, version: __APP_VERSION__ });
    usage.tracker.start();
  } catch (e) {
    console.warn('usage statistics did not start', e);
  }
}
