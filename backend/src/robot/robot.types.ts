export type RobotAction =
  | { type: 'move'; direction: 'forward' | 'backward' | 'left' | 'right'; distance_m: number }
  | { type: 'rotate'; direction: 'left' | 'right'; degrees: number }
  | { type: 'wait'; duration_ms: number }
  | { type: 'stop' };

export interface ChassisCmd {
  source: string;
  vx: number;
  vy: number;
  vz: number;
  priority: number;
}

export interface ChassisReply {
  success: boolean;
  message: string;
  current_owner: string;
  current_priority: number;
}
