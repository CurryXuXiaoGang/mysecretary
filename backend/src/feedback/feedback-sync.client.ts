import { InvokeCommand, InvokeCommandOutput, LambdaClient } from '@aws-sdk/client-lambda';

export interface FeedbackSyncRequest {
  id: string;
  category: string;
  content: string;
  platform: string | null;
  appVersion: string | null;
  createdAt: Date;
}

export type FeedbackSyncResult =
  | { status: 'created' | 'exists'; issueNumber: number; issueUrl: string }
  | { status: 'in_progress' }
  | { status: 'quota_exceeded' };

// 这个错误的消息会进日志：只写错误名和类别，绝不带反馈内容或 Lambda 的返回体
export class FeedbackSyncError extends Error {}

// 同步目标：把一条反馈交给错误分诊的处理程序，拿回 Issue 编号。做成抽象类，测试里可以换成假的
export abstract class FeedbackSyncClient {
  abstract readonly enabled: boolean;
  abstract sync(req: FeedbackSyncRequest): Promise<FeedbackSyncResult>;
}

// 比 Lambda 自己的 30 秒超时略长，让 Lambda 的超时先于客户端的超时暴露出来
export const INVOKE_TIMEOUT_MS = 35_000;

function parseResult(payload: Uint8Array | undefined): FeedbackSyncResult {
  let data: { status?: unknown; issueNumber?: unknown; issueUrl?: unknown } | null;
  try {
    data = JSON.parse(Buffer.from(payload ?? []).toString('utf8'));
  } catch {
    throw new FeedbackSyncError('分诊处理程序的返回不是 JSON');
  }
  if (data?.status === 'in_progress' || data?.status === 'quota_exceeded') return { status: data.status };
  if ((data?.status === 'created' || data?.status === 'exists') && typeof data.issueNumber === 'number' && typeof data.issueUrl === 'string') {
    return { status: data.status, issueNumber: data.issueNumber, issueUrl: data.issueUrl };
  }
  throw new FeedbackSyncError('分诊处理程序的返回格式不认识');
}

export class LambdaFeedbackSyncClient extends FeedbackSyncClient {
  readonly enabled: boolean;

  constructor(
    private readonly functionName: string | undefined,
    private readonly lambda: Pick<LambdaClient, 'send'>,
  ) {
    super();
    this.enabled = Boolean(functionName);
  }

  async sync(req: FeedbackSyncRequest): Promise<FeedbackSyncResult> {
    if (!this.functionName) throw new FeedbackSyncError('没有配置同步目标');

    let out: InvokeCommandOutput;
    try {
      out = await this.lambda.send(
        new InvokeCommand({
          FunctionName: this.functionName,
          InvocationType: 'RequestResponse',
          Payload: Buffer.from(
            JSON.stringify({
              type: 'feedback',
              id: req.id,
              category: req.category,
              content: req.content,
              platform: req.platform,
              appVersion: req.appVersion,
              createdAt: req.createdAt.toISOString(),
            }),
          ),
        }),
        { abortSignal: AbortSignal.timeout(INVOKE_TIMEOUT_MS) },
      );
    } catch (err) {
      throw new FeedbackSyncError(`调用分诊处理程序失败（${err instanceof Error ? err.name : 'Error'}）`);
    }
    if (out.FunctionError) throw new FeedbackSyncError(`分诊处理程序返回错误（${out.FunctionError}）`);
    return parseResult(out.Payload);
  }
}
