import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class RunCodeDto {
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  language: string;

  @IsString()
  @MaxLength(50000)
  source: string;

  @IsOptional()
  @IsString()
  @MaxLength(10000)
  stdin?: string;
}
