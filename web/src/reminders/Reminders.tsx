import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { onChanged, testMode } from '../api';
import { useChat } from '../chat/store';
import { useChanged, useComeback } from '../comeback';
import { ringBells } from './bell';
import { useRemind } from './useRemind';

// 登录以后一直在，什么都不画。打开了「在这台电脑上提醒我」就按点弹通知，测试账户里不弹
export function Reminders() {
  const working = useRemind() === 'on' && !testMode.on();
  const navigate = useNavigate();
  const go = useRef(navigate);
  useEffect(() => { go.current = navigate; });
  const bells = useRef<ReturnType<typeof ringBells> | null>(null);
  useEffect(() => {
    if (!working) return;
    const mine = bells.current = ringBells((path) => void go.current(path));
    return () => {
      bells.current = null;
      mine.stop();
    };
  }, [working]);
  // 任务、插件可能变了：说完一句、人回来，在页面上打勾、删除、改插件
  const reload = (plugin?: boolean) => bells.current?.reload(plugin);
  useChanged(useChat().replies, () => reload());
  useComeback(() => reload());
  useEffect(() => {
    onChanged(reload);
    return () => onChanged(() => {});
  }, []);
  return null;
}
