import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Test } from '@nestjs/testing';
import { ArmService } from './arm.service';

const mockSend = vi.fn().mockResolvedValue(undefined);
const mockReceive = vi.fn();
const mockConnect = vi.fn();
const mockClose = vi.fn();

vi.mock('zeromq', () => ({
  Request: function () {
    return { send: mockSend, receive: mockReceive, connect: mockConnect, close: mockClose };
  },
}));

const okReply = Buffer.from(
  JSON.stringify({ success: true, message: '指令已接受', current_owner: 'secretary', current_priority: 2 }),
);

describe('ArmService', () => {
  let service: ArmService;

  beforeEach(async () => {
    vi.clearAllMocks();
    mockReceive.mockResolvedValue([okReply]);
    const mod = await Test.createTestingModule({ providers: [ArmService] }).compile();
    service = mod.get(ArmService);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('moveJoints sends correct gripper command', async () => {
    const result = await service.moveJoints({ gripper: 90 });
    expect(mockSend).toHaveBeenCalledWith(
      expect.stringContaining('"joints":{"gripper":90}'),
    );
    expect(result).toContain('已完成');
  });

  it('home sends empty joints', async () => {
    const result = await service.home();
    const sent = JSON.parse(mockSend.mock.calls[0][0] as string);
    expect(sent.joints).toEqual({});
    expect(result).toContain('已完成');
  });

  it('uses correct source, priority, and default speed', async () => {
    await service.moveJoints({ base: 45 });
    const sent = JSON.parse(mockSend.mock.calls[0][0] as string);
    expect(sent.source).toBe('secretary');
    expect(sent.priority).toBe(2);
    expect(sent.speed).toBe(500);
  });

  it('respects custom speed', async () => {
    await service.moveJoints({ shoulder: 30 }, 200);
    const sent = JSON.parse(mockSend.mock.calls[0][0] as string);
    expect(sent.speed).toBe(200);
  });

  it('concurrency guard rejects second call', async () => {
    (service as any).isExecuting = true;
    const result = await service.moveJoints({ gripper: 0 });
    expect(result).toBe('机械臂正在执行其他任务，请稍后再试');
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('returns failure message on ZMQ error', async () => {
    mockReceive.mockRejectedValue(new Error('connection refused'));
    const result = await service.moveJoints({ gripper: 90 });
    expect(result).toContain('执行失败');
    expect(mockClose).toHaveBeenCalled();
  });

  it('closes socket after success', async () => {
    await service.moveJoints({ gripper: 45 });
    expect(mockClose).toHaveBeenCalled();
  });

  it('resets isExecuting after completion', async () => {
    await service.moveJoints({ gripper: 90 });
    expect((service as any).isExecuting).toBe(false);
  });
});
