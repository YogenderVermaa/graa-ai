import { IsIn, IsString, MaxLength, MinLength } from 'class-validator';

export class SaveAiKeyDto {
  @IsIn(['groq', 'gemini', 'openrouter'])
  provider: 'groq' | 'gemini' | 'openrouter';

  @IsString()
  @MinLength(10, { message: 'API key looks too short. Please paste the full key.' })
  @MaxLength(300)
  apiKey: string;
}
