import { Injectable } from '@nestjs/common';
import axios from 'axios';
import mammoth from 'mammoth';
import zlib from 'zlib';
import { AppLogger } from '../common/logger/app-logger.service';
import { AiService } from './ai.service';

@Injectable()
export class CurriculumParserService {
  constructor(
    private readonly ai: AiService,
    private readonly logger: AppLogger,
  ) {}

  private decodePdfString(raw: string): string {
    if (!raw) return '';
    if (raw.startsWith('<') && raw.endsWith('>')) {
      const hex = raw.slice(1, -1).replace(/\s+/g, '');
      if (hex.length % 2 === 0) {
        if (hex.toLowerCase().startsWith('feff')) {
          return Buffer.from(hex.slice(4), 'hex').toString('utf16le');
        }
        return Buffer.from(hex, 'hex').toString('latin1');
      }
    }
    return raw
      .replace(/\\([0-7]{1,3})/g, (_, oct) => String.fromCharCode(parseInt(oct, 8)))
      .replace(/\\([\\()nrtbf])/g, (_, esc) => {
        if (esc === 'n') return '\n';
        if (esc === 'r') return '\r';
        if (esc === 't') return '\t';
        return esc;
      });
  }

  private extractTextFromPdfPureNode(buffer: Buffer): string {
    const textPieces: string[] = [];
    let pos = 0;
    while (pos < buffer.length) {
      const streamIdx = buffer.indexOf('stream', pos);
      if (streamIdx === -1) break;
      let start = streamIdx + 6;
      if (buffer[start] === 0x0d && buffer[start + 1] === 0x0a) start += 2;
      else if (buffer[start] === 0x0a || buffer[start] === 0x0d) start += 1;
      const endIdx = buffer.indexOf('endstream', start);
      if (endIdx === -1) break;

      const streamBuffer = buffer.subarray(start, endIdx);
      const dictSlice = buffer.subarray(Math.max(0, streamIdx - 400), streamIdx).toString('latin1');
      let decompressed: Buffer | null = null;
      if (dictSlice.includes('/FlateDecode') || dictSlice.includes('/Fl')) {
        try {
          decompressed = zlib.inflateSync(streamBuffer);
        } catch {
          try {
            decompressed = zlib.inflateRawSync(streamBuffer);
          } catch {}
        }
      } else {
        decompressed = streamBuffer;
      }

      if (decompressed) {
        const content = decompressed.toString('latin1');
        const tjArrays = content.match(/\[([^\[\]]*)\]\s*TJ/g);
        if (tjArrays) {
          for (const arr of tjArrays) {
            const inner = arr.match(/\(([^()]*)\)|<([0-9a-fA-F\s]+)>/g);
            if (inner) {
              const line = inner.map((s) => this.decodePdfString(s.startsWith('(') ? s.slice(1, -1) : s)).join('');
              if (line.trim()) textPieces.push(line);
            }
          }
        }
        const tjMatches = content.match(/\(([^()]*)\)\s*Tj|<([0-9a-fA-F\s]+)>\s*Tj/g);
        if (tjMatches) {
          for (const m of tjMatches) {
            const raw = m.replace(/\s*Tj$/, '');
            const decoded = this.decodePdfString(raw.startsWith('(') ? raw.slice(1, -1) : raw);
            if (decoded.trim()) textPieces.push(decoded);
          }
        }
      }
      pos = endIdx + 9;
    }
    return textPieces.join(' ').replace(/\s+/g, ' ').trim();
  }

  private async transcribeImageWithVision(buffer: Buffer, mimeType: string): Promise<string> {
    const keys = this.ai.nvidiaKeys();
    if (keys.length === 0) return '';
    const dataUrl = `data:${mimeType};base64,${buffer.toString('base64')}`;
    for (const key of keys) {
      try {
        const response = await axios.post(
          'https://integrate.api.nvidia.com/v1/chat/completions',
          {
            model: process.env.NVIDIA_MODEL || 'meta/llama-3.2-11b-vision-instruct',
            messages: [
              {
                role: 'user',
                content: [
                  { type: 'text', text: 'Extract and transcribe all curriculum content, units, chapters, topics, textbooks, and grading criteria in clean markdown.' },
                  { type: 'image_url', image_url: { url: dataUrl } },
                ],
              },
            ],
            max_tokens: 3000,
            temperature: 0.1,
          },
          { headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, timeout: 45000 },
        );
        const result = response.data?.choices?.[0]?.message?.content?.trim();
        if (result) return result;
      } catch {
        continue;
      }
    }
    return '';
  }

  private isValidDocumentText(text: string): boolean {
    if (!text || text.trim().length < 20) return false;
    return (text.match(/[A-Za-z0-9]{2,}/g) || []).length >= 6;
  }

  private async extractViaMicroservice(buffer: Buffer, fileName: string): Promise<string | null> {
    const serviceUrl = process.env.PDF_EXTRACTOR_SERVICE_URL || process.env.PDF_EXTRACTOR_URL;
    if (!serviceUrl) return null;
    try {
      const endpoint = `${serviceUrl.replace(/\/+$/, '')}/extract`;
      const formData = new FormData();
      formData.append('file', new Blob([new Uint8Array(buffer)]), fileName);
      const res = await axios.post(endpoint, formData, { timeout: 45000 });
      if (res.data?.success && typeof res.data.text === 'string' && res.data.text.trim()) {
        return res.data.text.trim();
      }
    } catch (err) {
      this.logger.warn('CURRICULUM_PARSE', 'Microservice extraction failed; using local fallback', {
        err: err instanceof Error ? err.message : String(err),
      });
    }
    return null;
  }

  private async extractTextFromPdf(buffer: Buffer): Promise<string> {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const pdfModule = require('pdf-parse');
      const PDFParse = pdfModule.PDFParse || pdfModule.default?.PDFParse || (typeof pdfModule === 'function' ? pdfModule : null);
      if (PDFParse) {
        if (typeof PDFParse === 'function' && PDFParse.prototype?.getText) {
          const parser = new PDFParse({ data: buffer });
          const result = await parser.getText();
          if (typeof parser.destroy === 'function') await parser.destroy().catch(() => {});
          const text = (typeof result === 'string' ? result : result?.text || '').trim();
          if (this.isValidDocumentText(text)) return text;
        } else if (typeof PDFParse === 'function') {
          const data = await PDFParse(buffer).catch(() => null);
          const text = (typeof data?.text === 'string' ? data.text : '').trim();
          if (this.isValidDocumentText(text)) return text;
        }
      }
    } catch {}

    const streamText = this.extractTextFromPdfPureNode(buffer);
    if (this.isValidDocumentText(streamText)) return streamText;

    const visionText = await this.transcribeImageWithVision(buffer, 'image/png');
    if (this.isValidDocumentText(visionText)) return visionText.trim();

    throw new Error('Failed to parse PDF document. Please ensure the PDF is not password-protected or empty.');
  }

  async parseBuffer(buffer: Buffer, fileName: string, mimeType?: string) {
    const ext = fileName.toLowerCase().split('.').pop() || '';
    const microText = await this.extractViaMicroservice(buffer, fileName);
    if (microText) return { text: microText, fileName, charCount: microText.length };

    let text = '';
    if (ext === 'pdf' || mimeType === 'application/pdf') {
      text = await this.extractTextFromPdf(buffer);
    } else if (ext === 'docx' || mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
      const result = await mammoth.extractRawText({ buffer });
      text = result.value || '';
    } else if (['png', 'jpg', 'jpeg', 'webp'].includes(ext) || mimeType?.startsWith('image/')) {
      text = await this.transcribeImageWithVision(buffer, mimeType || `image/${ext === 'jpg' ? 'jpeg' : ext}`);
    } else {
      text = buffer.toString('utf-8');
    }

    const cleanedText = text.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    if (!cleanedText || cleanedText.length < 15) {
      throw new Error('The uploaded file appears to be empty or contains insufficient text.');
    }
    return { text: cleanedText, fileName, charCount: cleanedText.length };
  }
}
