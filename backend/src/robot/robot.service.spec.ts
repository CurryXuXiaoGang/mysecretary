import { Test } from '@nestjs/testing';
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import { RobotService } from './robot.service';

const mockSend = vi.fn().mockResolvedValue(undefined);
const mockReceive = vi.fn();
const mockClose = vi.fn();
const mockConnect = vi.fn();

vi.mock('zeromq', () => ({
  Request: vi.fn().mockImplementation(function () {
    return {
      connect: mockConnect,
      send: mockSend,
      receive: mockReceive,
      close: mockClose,
    };
  }),
}));

describe('RobotService', () => {
  let service: RobotService;

  beforeEach(async () => {
    const module = await Test.createTestingModule({
      providers: [RobotService],
    }).compile();
    service = module.get(RobotService);

    mockReceive.mockResolvedValue([
      Buffer.from(JSON.stringify({ success: true, message: '指令已接受' })),
    ]);
    vi.spyOn(service as any, 'sleep').mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('rotate left sends positive vz and returns Chinese summary', async () => {
    const result = await service.executeSequence([
      { type: 'rotate', direction: 'left', degrees: 90 },
    ]);
    expect(result).toBe('已完成：左转90度');
    const cmds = mockSend.mock.calls.map(([arg]: [string]) => JSON.parse(arg));
    // First cmd: motion; second: stop after rotate; third: final stop in finally
    expect(cmds[0].vz).toBe(0.5);
    expect(cmds[0].vx).toBe(0);
    expect(cmds[0].source).toBe('secretary');
    expect(cmds[0].priority).toBe(2);
  });

  it('rotate right sends negative vz', async () => {
    await service.executeSequence([{ type: 'rotate', direction: 'right', degrees: 45 }]);
    const cmds = mockSend.mock.calls.map(([arg]: [string]) => JSON.parse(arg));
    expect(cmds[0].vz).toBe(-0.5);
  });

  it('move forward sends positive vx', async () => {
    const result = await service.executeSequence([
      { type: 'move', direction: 'forward', distance_m: 1.0 },
    ]);
    expect(result).toBe('已完成：前进1米');
    const cmds = mockSend.mock.calls.map(([arg]: [string]) => JSON.parse(arg));
    expect(cmds[0].vx).toBe(0.25);
    expect(cmds[0].vy).toBe(0);
    expect(cmds[0].vz).toBe(0);
  });

  it('move left sends positive vy', async () => {
    await service.executeSequence([{ type: 'move', direction: 'left', distance_m: 0.5 }]);
    const cmds = mockSend.mock.calls.map(([arg]: [string]) => JSON.parse(arg));
    expect(cmds[0].vy).toBe(0.25);
    expect(cmds[0].vx).toBe(0);
  });

  it('stop sends zero velocity', async () => {
    const result = await service.executeSequence([{ type: 'stop' }]);
    expect(result).toBe('已完成：停止');
    const cmds = mockSend.mock.calls.map(([arg]: [string]) => JSON.parse(arg));
    expect(cmds[0]).toMatchObject({ vx: 0, vy: 0, vz: 0 });
  });

  it('wait does not send any ZMQ command', async () => {
    const result = await service.executeSequence([{ type: 'wait', duration_ms: 500 }]);
    expect(result).toBe('已完成：等待500ms');
    // Only the final stop in finally block
    expect(mockSend).toHaveBeenCalledTimes(1);
  });

  it('executes a multi-step sequence and returns combined summary', async () => {
    const result = await service.executeSequence([
      { type: 'rotate', direction: 'left', degrees: 90 },
      { type: 'move', direction: 'forward', distance_m: 1.0 },
    ]);
    expect(result).toBe('已完成：左转90度，前进1米');
  });

  it('rejects concurrent execution', async () => {
    // Mock sleep to take real time so isExecuting stays true
    vi.spyOn(service as any, 'sleep').mockImplementation(
      () => new Promise(resolve => setTimeout(resolve, 50))
    );
    const first = service.executeSequence([{ type: 'wait', duration_ms: 50 }]);
    const second = service.executeSequence([{ type: 'stop' }]);
    const secondResult = await second;
    expect(secondResult).toBe('机器人正在执行其他任务，请稍后再试');
    await first;
  });
});
