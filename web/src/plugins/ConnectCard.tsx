import { Ref, useMemo } from 'react';
import { generate } from 'lean-qr/nano';
import { Flow } from './types';
import { feishuLink } from './url';

// 二维码在本机画，链接不发给任何别的服务。白底黑块，四周留 4 格空白：深色模式下也扫得出
function Qr({ text }: { text: string }) {
  const { size, path } = useMemo(() => {
    const code = generate(text);
    let d = '';
    for (let y = 0; y < code.size; y++) for (let x = 0; x < code.size; x++) if (code.get(x, y)) d += `M${x} ${y}h1v1h-1z`;
    return { size: code.size, path: d };
  }, [text]);
  return (
    // 每格 4 个屏幕像素：第 1 步的链接长、格子密，小了扫不动。卡片放不下时跟着缩
    <svg style={{ width: (size + 8) * 4 }} viewBox={`-4 -4 ${size + 8} ${size + 8}`} shapeRendering="crispEdges" aria-hidden="true">
      <rect x={-4} y={-4} width={size + 8} height={size + 8} fill="#FFF" />
      <path d={path} fill="#000" />
    </svg>
  );
}

// 没有 flow 时这里是空的，但读屏的那一块一直在：卡片出现、换步、失败都念得出来。
// 两步之间用的是同样几个节点，不闪、不丢焦点
export function ConnectCard({ ref, flow, busy, checking, onStart, onCheck }: {
  ref: Ref<HTMLDivElement>; flow: Flow | null; busy: boolean; checking: boolean; onStart: () => void; onCheck: () => void;
}) {
  const waiting = flow?.state === 'waiting';
  const link = waiting ? feishuLink(flow.link) : null;
  return (
    <div ref={ref} tabIndex={-1} className={flow ? 'card connectcard' : undefined}>
      {waiting && <div className="connectbar" aria-hidden="true">{Array.from({ length: flow!.totalSteps }, (_, i) => <i key={i} className={i < flow!.step ? 'on' : undefined} />)}</div>}
      <div role="status">
        {flow && <>
          <b>{flow.title}</b>
          <p className="weak">{flow.text}</p>
          {flow.notice && <p className="notice">{flow.notice}</p>}
        </>}
      </div>
      {link && <div className="qrbox"><Qr text={link} /><span className="weak">{flow!.scanHint}</span></div>}
      {link && <a className="primary" href={link} target="_blank" rel="noopener noreferrer">{flow!.openLabel}</a>}
      {link && flow!.expiresText && <p className="weak">{flow!.expiresText}</p>}
      {/* 查的时候不用 disabled：按钮会丢焦点 */}
      {waiting && <button aria-disabled={busy || checking} onClick={onCheck}>{flow.checkLabel}</button>}
      {flow?.state === 'failed' && flow.retryLabel && <button className="primary" disabled={busy} onClick={onStart}>{flow.retryLabel}</button>}
    </div>
  );
}
