import { Injectable, Logger } from '@nestjs/common';
import { Request } from 'zeromq';
import { RobotAction, ChassisCmd, ChassisReply } from './robot.types';

const LINEAR_SPEED_MPS = 0.25;
const ANGULAR_SPEED_RADS = 0.5;
const ZMQ_ADDR = 'tcp://localhost:5556';
const ZMQ_TIMEOUT_MS = 500;

@Injectable()
export class RobotService {
  private readonly logger = new Logger(RobotService.name);
  private isExecuting = false;

  async executeSequence(actions: RobotAction[]): Promise<string> {
    if (this.isExecuting) {
      return '机器人正在执行其他任务，请稍后再试';
    }
    this.isExecuting = true;
    const sock = new Request();
    const completed: string[] = [];
    try {
      sock.connect(ZMQ_ADDR);
      for (const action of actions) {
        const desc = await this.executeAction(sock, action);
        completed.push(desc);
      }
      return `已完成：${completed.join('，')}`;
    } catch (e: any) {
      const doneStr = completed.length > 0 ? `（已完成：${completed.join('，')}）` : '';
      this.logger.error(`Robot sequence error: ${e.message}`);
      return `执行失败${doneStr}：${e.message}`;
    } finally {
      try {
        await this.sendCmd(sock, { source: 'secretary', vx: 0, vy: 0, vz: 0, priority: 2 });
      } catch { /* best-effort stop */ }
      sock.close();
      this.isExecuting = false;
    }
  }

  private async executeAction(sock: Request, action: RobotAction): Promise<string> {
    switch (action.type) {
      case 'move': {
        const { vx, vy } = this.moveVelocity(action.direction);
        const durationMs = Math.round((action.distance_m / LINEAR_SPEED_MPS) * 1000);
        await this.sendCmd(sock, { source: 'secretary', vx, vy, vz: 0, priority: 2 });
        await this.sleep(durationMs);
        await this.sendCmd(sock, { source: 'secretary', vx: 0, vy: 0, vz: 0, priority: 2 });
        const dirLabel = { forward: '前进', backward: '后退', left: '左平移', right: '右平移' }[action.direction];
        return `${dirLabel}${action.distance_m}米`;
      }
      case 'rotate': {
        const vz = action.direction === 'left' ? ANGULAR_SPEED_RADS : -ANGULAR_SPEED_RADS;
        const durationMs = Math.round(((action.degrees * Math.PI) / 180 / ANGULAR_SPEED_RADS) * 1000);
        await this.sendCmd(sock, { source: 'secretary', vx: 0, vy: 0, vz, priority: 2 });
        await this.sleep(durationMs);
        await this.sendCmd(sock, { source: 'secretary', vx: 0, vy: 0, vz: 0, priority: 2 });
        const dirLabel = action.direction === 'left' ? '左转' : '右转';
        return `${dirLabel}${action.degrees}度`;
      }
      case 'wait': {
        await this.sleep(action.duration_ms);
        return `等待${action.duration_ms}ms`;
      }
      case 'stop': {
        await this.sendCmd(sock, { source: 'secretary', vx: 0, vy: 0, vz: 0, priority: 2 });
        return '停止';
      }
    }
  }

  private moveVelocity(direction: 'forward' | 'backward' | 'left' | 'right'): { vx: number; vy: number } {
    switch (direction) {
      case 'forward':  return { vx:  LINEAR_SPEED_MPS, vy: 0 };
      case 'backward': return { vx: -LINEAR_SPEED_MPS, vy: 0 };
      case 'left':     return { vx: 0, vy:  LINEAR_SPEED_MPS };
      case 'right':    return { vx: 0, vy: -LINEAR_SPEED_MPS };
    }
  }

  private async sendCmd(sock: Request, cmd: ChassisCmd): Promise<ChassisReply> {
    await sock.send(JSON.stringify(cmd));
    let timerId: ReturnType<typeof setTimeout> | undefined;
    const timeoutP = new Promise<never>((_, reject) => {
      timerId = setTimeout(() => reject(new Error(`机器人未连接`)), ZMQ_TIMEOUT_MS);
    });
    const receiveP = sock.receive() as Promise<Buffer[]>;
    receiveP.catch(() => {});  // prevent UnhandledRejection when socket closes during timeout
    try {
      const [reply] = await Promise.race([receiveP, timeoutP]);
      return JSON.parse(reply.toString()) as ChassisReply;
    } finally {
      clearTimeout(timerId);
    }
  }

  private sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}
