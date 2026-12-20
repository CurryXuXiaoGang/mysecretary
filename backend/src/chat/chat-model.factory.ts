import { Logger } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { ChatOpenAI } from '@langchain/openai';
import { ChatAnthropic } from '@langchain/anthropic';

const logger = new Logger('createChatModel');

export function createChatModel(config: Pick<ConfigService, 'get'>): BaseChatModel {
  const provider = config.get<string>('llm.provider', 'deepseek');
  logger.log(`LLM provider: ${provider}`);

  if (provider === 'claude') {
    const apiKey = config.get<string>('claude.api_key');
    const model = config.get<string>('claude.model', 'claude-sonnet-4-6');
    if (!apiKey || apiKey === 'YOUR_CLAUDE_API_KEY') {
      throw new Error('claude.api_key 未配置，请在 config.yaml 中填写 Claude API Key');
    }
    const baseURL = config.get<string>('claude.base_url');
    return new ChatAnthropic({
      apiKey,
      model,
      ...(baseURL ? { anthropicApiUrl: baseURL } : {}),
      streaming: true,
      temperature: 0.3,
      maxTokens: 4096,
    });
  }

  // 默认 DeepSeek（OpenAI 兼容接口）
  const apiKey = config.get<string>('deepseek.api_key');
  const baseURL = config.get<string>('deepseek.base_url', 'https://api.deepseek.com/v1');
  const model = config.get<string>('deepseek.model', 'deepseek-chat');
  if (!apiKey || apiKey === 'YOUR_DEEPSEEK_API_KEY') {
    throw new Error('deepseek.api_key 未配置，请在 config.yaml 中填写 DeepSeek API Key');
  }
  return new ChatOpenAI({
    apiKey,
    configuration: { baseURL },
    modelName: model,
    streaming: true,
    temperature: 0.3,
  });
}
