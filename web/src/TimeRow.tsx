import { useRef, useState } from 'react';

// 服务端的时间可能带秒，显示到分。只有完整的值才交出去；
// save 返回 Promise 时：失败恢复原值
export function TimeRow({ label, value, save }: { label: string; value: string; save: (v: string) => void | Promise<void> }) {
  const [draft, setDraft] = useState<string | null>(null);
  const latest = useRef(0);
  return (
    <label className="kv">
      <span>{label}</span>
      <input type="time" value={draft ?? value.slice(0, 5)}
        onBlur={() => setDraft((d) => (d === '' ? null : d))}
        onChange={(e) => {
          const next = e.target.value;
          setDraft(next);
          if (!/^\d\d:\d\d$/.test(next)) return;
          const n = ++latest.current;
          const settle = () => { if (n === latest.current) setDraft(null); };
          // 同步的 save（引导页）直接写回 value
          const saving = save(next);
          if (saving) void saving.then(settle, settle);
          else settle();
        }} />
    </label>
  );
}
