import { Test } from '@nestjs/testing';
import { describe, it, expect, beforeEach } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { LlmService } from './llm.service';
import { TasksService } from '../tasks/tasks.service';
import { UsersService } from '../users/users.service';
import { SearchService } from '../search/search.service';
import { CreditService } from '../billing/credit.service';
import { fakeCredit, fakeSearch } from './testing/search-stubs';
import { analyticsOff } from '../analytics/testing/analytics-stub';

describe('LlmService.buildTools', () => {
  let service: LlmService;

  beforeEach(async () => {
    const module = await Test.createTestingModule({
      providers: [
        LlmService,
        analyticsOff(),
        {
          provide: ConfigService,
          useValue: {
            get: (key: string, def?: unknown) => {
              const map: Record<string, unknown> = {
                'llm.provider': 'deepseek',
                'deepseek.api_key': 'test-key',
                'deepseek.base_url': 'https://api.deepseek.com/v1',
                'deepseek.model': 'deepseek-chat',
              };
              return map[key] ?? def;
            },
          },
        },
        { provide: TasksService, useValue: {} },
        { provide: UsersService, useValue: {} },
        { provide: SearchService, useValue: fakeSearch() },
        { provide: CreditService, useValue: fakeCredit() },
      ],
    }).compile();
    service = module.get(LlmService);
  });

  it('buildTools returns the 8 non-robot tools and none of the robot tools', () => {
    const tools = service.buildTools({ id: 'u1' } as any);
    const names = tools.map(t => t.name);
    expect(tools).toHaveLength(8);
    expect(names).not.toContain('control_robot');
    expect(names).not.toContain('control_arm');
    expect(names).not.toContain('capture_image');
  });

  it('passes the DeepSeek API key to the model client (openAIApiKey is ignored by @langchain/openai 1.x)', () => {
    expect((service as any).llm.apiKey).toBe('test-key');
  });

  it('keeps every other tool available', () => {
    const names = service.buildTools({ id: 'u1' } as any).map(t => t.name);
    expect(names).toEqual(
      expect.arrayContaining(['query_tasks', 'create_task', 'update_task', 'delete_task', 'decompose_task', 'undo_last_change', 'sync_calendar', 'update_user_habit']),
    );
  });

  /* 机器人、机械臂工具已暂时注释掉，对应的用例同步停用；今后机器人放到单独容器时再恢复。
  it('control_robot tool calls robotService.executeSequence', async () => {
    const tools = service.buildTools({ id: 'u1' } as any);
    const robotTool = tools.find(t => t.name === 'control_robot')!;
    const result = await (robotTool as any).invoke({
      actions: [{ type: 'rotate', direction: 'left', degrees: 90 }],
    });
    expect(result).toBe('已完成：左转90度');
  });

  it('control_arm tool calls armService.moveJoints for gripper', async () => {
    const tools = service.buildTools({ id: 'u1' } as any);
    const armTool = tools.find(t => t.name === 'control_arm')!;
    const result = await (armTool as any).invoke({ joints: { gripper: 90 } });
    expect(result).toContain('已完成');
  });

  it('control_arm tool calls armService.home when home=true', async () => {
    const tools = service.buildTools({ id: 'u1' } as any);
    const armTool = tools.find(t => t.name === 'control_arm')!;
    const result = await (armTool as any).invoke({ home: true });
    expect(result).toContain('已完成');
  });
  */
});
