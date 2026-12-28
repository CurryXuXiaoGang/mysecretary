import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsIn, IsInt, IsISO8601, IsObject, IsOptional, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';

// 接口免登录，内容会进公开 Issue：每个字段只收代码标识符形状的值，塞不进一段话

const MAX_POSITION = 10_000_000;

export class ClientErrorFrameDto {
  @IsOptional()
  @Matches(/^[A-Za-z0-9_.$<>#[\]-]{0,120}$/)
  fn?: string;

  @MaxLength(200)
  @Matches(/^(?!.*\.\.)(package:[A-Za-z0-9_./-]+|dart:[A-Za-z0-9_./-]+|\/assets\/[A-Za-z0-9_-]+\.js)$/)
  file: string;

  @IsInt()
  @Min(0)
  @Max(MAX_POSITION)
  line: number;

  @IsInt()
  @Min(0)
  @Max(MAX_POSITION)
  col: number;
}

export class ClientErrorDto {
  @IsIn(['android', 'ios', 'web'])
  platform: string;

  @Matches(/^[A-Za-z0-9_.$<>]{1,80}$/)
  type: string;

  @IsArray()
  @ArrayMaxSize(30)
  @IsObject({ each: true }) // 帧位置上放数组时 ValidateNested 不拦
  @ValidateNested({ each: true })
  @Type(() => ClientErrorFrameDto)
  frames: ClientErrorFrameDto[];

  @Matches(/^\/[A-Za-z0-9_:/-]{0,60}$/)
  page: string;

  @Matches(/^\d{1,4}\.\d{1,4}\.\d{1,4}(\+\d{1,10})?$/)
  appVersion: string;

  // 小数秒的位数 ISO 8601 不限，所以另外限长
  @MaxLength(40)
  @IsISO8601()
  occurredAt: string;
}
