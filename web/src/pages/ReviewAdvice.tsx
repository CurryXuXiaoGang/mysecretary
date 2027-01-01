import { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { record } from '../analytics/usage';
import { api, ApiError } from '../api';
import { useLoad } from '../calendar/useLoad';
import { useChat } from '../chat/store';
import { useChanged } from '../comeback';
import { t } from '../i18n';
import { onTap } from '../onTap';
import { useMounted } from '../useMounted';
import { perView, ReviewView } from './reviewText';

type Advice = { text: string; writtenAt: string; outdated: boolean };
const time = (x: Advice) => Date.parse(x.writtenAt);

// 秘书按这一期的数字和目标写的几条建议：点了才写、才扣点，存在服务端，再打开直接看。
// 外面用周期编号做 key，一期一个：翻页以后，上一期正在写的、没写成的原因、晚到的结果都不会带过来。
// review 是复盘的数据，换了一份就是刚重取过：建议也安静地重取一次，看数字变了没有
export function ReviewAdvice({ period, view, review }: { period: string; view: ReviewView; review: unknown }) {
  const { data, error, status, reload } = useLoad<{ advice: Advice | null }>(`/review-advice?period=${period}`);
  const { refresh } = useChat();
  const [written, setWritten] = useState<Advice>(); // 点了以后服务端给的：刚写好的，或者早就写好、还没看过的
  const [writing, setWriting] = useState(false);
  const [failure, setFailure] = useState<{ reason: string; noCredits: boolean; before?: string }>(); // before：那时有的是哪一份
  const mounted = useMounted();
  const cost = useId();
  useChanged(review, () => { if (!writing) void reload(); });

  // 写之前发出的读取可能晚到，写好以后再取也可能没取到：和取到的比，用后写的那份。一样晚就用取到的，它知道数字后来变了没有
  const got = data?.advice;
  const advice = written && !(got && time(got) >= time(written)) ? written : got;
  // 没写成以后取到了更新的一份（断网时其实写好了，或者别的窗口刚写完）：没写成的原因就过时了，扣掉的点也要重取
  const superseded = failure !== undefined && failure.before !== advice?.writtenAt;
  useChanged(superseded, () => { if (superseded) refresh(); });

  const write = async () => {
    const seen = advice?.writtenAt; // 现在显示的是哪一份。服务端存着更晚写的就直接给，不再写、不再扣点
    setWriting(true);
    setFailure(undefined);
    try {
      setWritten((await api<{ advice: Advice }>('/review-advice', 'POST', { period, seen })).advice);
      refresh(); // 扣了点。翻了月、去了别的页面也要重取
    } catch (e) {
      const why = e as ApiError, noCredits = why.code === 'INSUFFICIENT_CREDITS';
      setFailure({ reason: why.status === 404 ? t('errorGeneric') : why.message, noCredits, before: seen }); // 旧服务端的 404 是英文原话
      if (noCredits) refresh();
      else if (mounted.current) void reload(); // 可能其实写好了：有新的就直接显示
    }
    setWriting(false);
  };

  if (!data && (!error || status === 404)) return null; // 还不知道写没写过，或者发布途中碰到旧服务端、没有这个接口：先不画
  return (
    <>
      <h3>{t('reviewAdviceTitle')}</h3>
      <div className="card advice">
        {!data ? (
          <>
            <p className="error">{error}</p>
            <button type="button" className="outlined" onClick={() => void reload()}>{t('retry')}</button>
          </>
        ) : (
          <>
            {/* 写好要等一会儿，读屏时写好了自己念出来 */}
            <div aria-live="polite">
              {advice ? advice.text.split('\n').filter((x) => x.trim()).map((x, i) => <p key={i}>{x}</p>) : <p>{t(perView('reviewAdviceIntro', view))}</p>}
              {advice?.outdated && <p className="weak">{t('reviewAdviceOutdated')}</p>}
            </div>
            {failure && !superseded && (
              <p className="error" role="alert">
                {failure.reason}
                {failure.noCredits && <Link to="/billing" onClick={() => record('billing_viewed', { from: 'banner' })}>{t('billingPageTitle')}</Link>}
              </p>
            )}
            <button type="button" className="outlined" disabled={writing} aria-describedby={cost} onClick={onTap(() => void write())}>
              {t(writing ? 'reviewAdviceWriting' : advice ? 'reviewAdviceRewrite' : 'reviewAdviceWrite')}
            </button>
            <div id={cost} className="weak">{t('reviewAdviceCost')}</div>
          </>
        )}
      </div>
    </>
  );
}
