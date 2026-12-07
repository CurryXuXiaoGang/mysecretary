import { Injectable, Logger } from '@nestjs/common';
import { Request } from 'zeromq';
import { ArmCmd, ArmReply } from './arm.types';

const ARM_ADDR = 'tcp://localhost:5557';
const ARM_TIMEOUT_MS = 500;
const DEFAULT_SPEED = 500;

@Injectable()
export class ArmService {
  private readonly logger = new Logger(ArmService.name);
  private isExecuting = false;

  async moveJoints(joints: Record<string, number>, speed = DEFAULT_SPEED): Promise<string> {
    return this.send({ joints, speed });
  }

  async home(speed = DEFAULT_SPEED): Promise<string> {
    return this.send({ joints: {}, speed });
  }

  private async send({ joints, speed }: { joints: Record<string, number>; speed: number }): Promise<string> {
    if (this.isExecuting) return '机械臂正在执行其他任务，请稍后再试';
    this.isExecuting = true;
    const sock = new Request();
    try {
      sock.connect(ARM_ADDR);
      const cmd: ArmCmd = { source: 'secretary', priority: 2, speed, joints };
      await sock.send(JSON.stringify(cmd));
      let timerId: ReturnType<typeof setTimeout> | undefined;
      const timeoutP = new Promise<never>((_, reject) => {
        timerId = setTimeout(
          () => reject(new Error(`机械臂未连接`)),
          ARM_TIMEOUT_MS,
        );
      });
      const receiveP = sock.receive() as Promise<Buffer[]>;
      receiveP.catch(() => {});  // prevent UnhandledRejection when socket closes during timeout
      try {
        const [raw] = await Promise.race([receiveP, timeoutP]);
        const reply = JSON.parse(raw.toString()) as ArmReply;
        return reply.success ? `已完成：${reply.message}` : `执行失败：${reply.message}`;
      } finally {
        clearTimeout(timerId);
      }
    } catch (e: any) {
      this.logger.error(`Arm command error: ${e.message}`);
      return `执行失败：${e.message}`;
    } finally {
      sock.close();
      this.isExecuting = false;
    }
  }
}
