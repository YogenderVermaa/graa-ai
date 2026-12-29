import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, MaxLength } from 'class-validator';

export class ToggleDayCompletionDto {
  @IsOptional()
  @IsBoolean()
  completed?: boolean;
}

export class ReverifyVideoDto {
  @IsOptional()
  @IsString()
  @MaxLength(20)
  language?: string;

  @IsOptional()
  @IsIn(['global', 'localized', 'both'])
  type?: 'global' | 'localized' | 'both';
}

export class SubmitQuizDto {
  @IsArray()
  @ArrayMaxSize(25)
  @IsInt({ each: true })
  answers: number[];
}

export class SubmitPracticeDto {
  @IsOptional()
  @IsString()
  @MaxLength(25000)
  code?: string;

  @IsOptional()
  @IsString()
  @MaxLength(25000)
  submission?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  language?: string;
}
