export type ArmJoints = {
  base?: number;
  shoulder?: number;
  elbow?: number;
  wrist_flex?: number;
  wrist_roll?: number;
  gripper?: number;
};

export type ArmCmd = {
  source: string;
  priority: number;
  speed: number;
  joints: Record<string, number>;
};

export type ArmReply = {
  success: boolean;
  message: string;
  current_owner: string;
  current_priority: number;
  joint_states?: Record<string, number> | null;
};
