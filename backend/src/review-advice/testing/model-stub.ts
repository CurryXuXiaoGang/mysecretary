import { AIMessageChunk } from '@langchain/core/messages';

/** 模型一块一块吐字的样子，和 DeepSeek 一样：正文切成两块，接着一块说为什么停（正常写完是 stop），用量单独在最后。
 *  ended 是 null：没说为什么停就收了尾，模型服务中途出事时是这样 */
export async function* streamed(text: string, outputTokens?: number, ended: string | null = 'stop'): AsyncGenerator<AIMessageChunk> {
  const half = Math.ceil(text.length / 2);
  yield new AIMessageChunk({ content: text.slice(0, half) });
  yield new AIMessageChunk({ content: text.slice(half) });
  if (ended !== null) yield new AIMessageChunk({ content: '', response_metadata: { finish_reason: ended } });
  if (outputTokens === undefined) return;
  yield new AIMessageChunk({ content: '', usage_metadata: { input_tokens: 10, output_tokens: outputTokens, total_tokens: 10 + outputTokens } });
}
