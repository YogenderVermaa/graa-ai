import { BadGatewayException, Body, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { OtpVerifiedGuard } from '../../common/guards/otp-verified.guard';
import { RunCodeDto } from './dto/runner.dto';

interface RunResult {
  output: string;
  stdout: string;
  stderr: string;
  code: number;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const PAIZA_LANG: Record<string, string> = {
  javascript: 'javascript', typescript: 'typescript', python: 'python3', java: 'java',
  cpp: 'cpp', c: 'c', go: 'go', rust: 'rust', ruby: 'ruby', php: 'php', csharp: 'csharp',
};

@ApiTags('Code Runner')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, OtpVerifiedGuard)
@Controller('run')
export class RunnerController {
  private async runPaiza(language: string, source: string, stdin: string): Promise<RunResult> {
    const lang = PAIZA_LANG[language.toLowerCase()] || language.toLowerCase();
    const create = await fetch('https://api.paiza.io/runners/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ source_code: source, language: lang, input: stdin, api_key: 'guest', longpoll: 'true' }),
    });
    if (create.status === 429) throw new Error('Code runner is busy (rate limit). Try again in a moment.');
    if (!create.ok) throw new Error(`Runner error (${create.status})`);
    const created = await create.json();
    if (!created.id) throw new Error('Could not start the runner');

    for (let i = 0; i < 25; i++) {
      const r = await fetch(`https://api.paiza.io/runners/get_details?id=${created.id}&api_key=guest`);
      const d = await r.json();
      if (d.status === 'completed') {
        const stdout = d.stdout || '';
        const stderr = d.stderr || d.build_stderr || '';
        const output = [d.build_stderr, d.stdout, d.stderr].filter(Boolean).join('\n').trim();
        return { output: output || '(no output)', stdout, stderr, code: Number(d.exit_code ?? 0) };
      }
      await sleep(700);
    }
    throw new Error('Execution timed out');
  }

  private async runPiston(base: string, language: string, source: string, stdin: string): Promise<RunResult> {
    const runtimes = await (await fetch(`${base}/runtimes`)).json();
    const l = language.toLowerCase();
    const rt = runtimes.find((r: { language: string; aliases?: string[] }) => r.language === l || r.aliases?.includes(l));
    if (!rt) throw new Error(`Running ${language} isn't supported here.`);
    const res = await fetch(`${base}/execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ language: rt.language, version: rt.version, files: [{ content: source }], stdin, run_timeout: 10000 }),
    });
    const data = await res.json();
    const run = data.run ?? {};
    const output = [data.compile?.stderr, run.stdout, run.stderr].filter(Boolean).join('\n').trim();
    return { output: output || '(no output)', stdout: run.stdout ?? '', stderr: run.stderr ?? '', code: run.code ?? 0 };
  }

  @Post()
  @HttpCode(200)
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  async run(@Body() body: RunCodeDto) {
    try {
      const pistonUrl = process.env.PISTON_URL;
      return pistonUrl
        ? await this.runPiston(pistonUrl.replace(/\/$/, ''), body.language, body.source, typeof body.stdin === 'string' ? body.stdin : '')
        : await this.runPaiza(body.language, body.source, typeof body.stdin === 'string' ? body.stdin : '');
    } catch (err) {
      throw new BadGatewayException(err instanceof Error ? err.message : 'Code runner is unavailable right now');
    }
  }
}
