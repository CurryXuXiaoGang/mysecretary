import { useState } from 'react';
import { Link } from 'react-router-dom';
import { testMode } from '../api';
import { t } from '../i18n';
import { setRemind, useRemind } from './useRemind';

// 设置页的一组：在这台电脑上提醒我。手机浏览器里、不能弹通知的浏览器里没有
export function RemindSwitch({ test }: { test: boolean }) {
  const state = useRemind();
  const [refused, setRefused] = useState(false); // 刚才想开，浏览器没让
  if (state === 'no') return null;
  const blocked = state === 'blocked' || (state === 'off' && refused), on = state === 'on' || state === 'blocked';
  return (
    <div className="card group">
      {test ? <div className="kv weak">{t('pluginReminderTestAccount')}</div> : (
        <label className="kv">
          <span>{t('remindHere')}<span className={blocked ? 'warn hint' : 'weak hint'} role="status">{t(blocked ? 'remindHereBlocked' : 'remindHereHint')}</span></span>
          <input type="checkbox" role="switch" className={state === 'blocked' ? 'switch blocked' : 'switch'} checked={on} onChange={(e) => void setRemind(e.target.checked).then((ok) => setRefused(!ok))} />
        </label>
      )}
    </div>
  );
}

// 设了提醒的插件：这台电脑响不响，单独一行。手机浏览器里、测试账户里不写
export function RingsHere() {
  const state = useRemind();
  if (state === 'no' || testMode.on()) return null;
  if (state === 'on' || state === 'blocked') return <span className="hint">{t(state === 'on' ? 'remindHereOn' : 'remindHereBlocked')}</span>;
  return <span className="hint">{t('remindHereOff')} <Link to="/settings">{t('remindHereGo')}</Link></span>;
}
