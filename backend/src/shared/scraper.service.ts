import { Injectable } from '@nestjs/common';
import axios from 'axios';
import * as cheerio from 'cheerio';
import { getLanguage } from '../common/constants/languages';
import { AppLogger } from '../common/logger/app-logger.service';
import { AiService, VideoCandidateInfo } from './ai.service';

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

export interface WebResult {
  title: string;
  url: string;
  snippet: string;
  source: string;
}

export interface VideoResult {
  title: string;
  url: string;
  videoId: string;
  thumbnail: string;
  channel?: string;
}

export interface DualVideoResult extends VideoResult {
  global: VideoResult | null;
  localized: VideoResult | null;
  activeType?: 'global' | 'localized';
}

export interface SearchVideoContext {
  goalTitle?: string;
  phase?: string;
  category?: string;
  description?: string;
  language?: string;
  strictLanguage?: boolean;
}

export interface GatherSourcesOptions {
  goalTitle?: string;
  phase?: string;
  category?: string;
  description?: string;
  language?: string;
}

interface RawCandidate {
  videoId: string;
  title: string;
  durationSec: number;
  views: number;
  channel?: string;
  snippet?: string;
}

const STOPWORDS = new Set([
  'the', 'a', 'an', 'to', 'of', 'in', 'on', 'for', 'and', 'with', 'how', 'your', 'you',
  'learn', 'tutorial', 'guide', 'course', 'day', 'video', 'watch', 'lecture', 'full',
  'का', 'की', 'के', 'में', 'पर', 'और', 'से', 'को', 'है', 'हैं', 'क्या', 'कैसे', 'एक',
]);

@Injectable()
export class ScraperService {
  constructor(
    private readonly ai: AiService,
    private readonly logger: AppLogger,
  ) {}

  private hostnameOf(url: string): string {
    try {
      return new URL(url).hostname.replace(/^www\./, '');
    } catch {
      return '';
    }
  }

  private unwrapDuckUrl(href: string): string {
    try {
      if (href.startsWith('//')) href = `https:${href}`;
      const u = new URL(href, 'https://duckduckgo.com');
      const uddg = u.searchParams.get('uddg');
      return uddg ? decodeURIComponent(uddg) : href;
    } catch {
      return href;
    }
  }

  async searchWeb(query: string, limit = 5): Promise<WebResult[]> {
    try {
      const res = await axios.get('https://html.duckduckgo.com/html/', {
        params: { q: query },
        headers: { 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9' },
        timeout: 12000,
      });
      const $ = cheerio.load(res.data as string);
      const results: WebResult[] = [];
      $('.result').each((_, el) => {
        if (results.length >= limit) return;
        const anchor = $(el).find('a.result__a').first();
        const title = anchor.text().trim();
        const url = this.unwrapDuckUrl(anchor.attr('href') || '');
        if (!title || !url || !url.startsWith('http')) return;
        const snippet = $(el).find('.result__snippet').first().text().trim();
        results.push({ title, url, snippet, source: this.hostnameOf(url) });
      });
      return results;
    } catch (err) {
      this.logger.warn('SCRAPE_WEB', 'searchWeb failed', { query, err: String(err) });
      return [];
    }
  }

  private isSafePublicUrl(rawUrl: string): boolean {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
      const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
      if (
        host === 'localhost' ||
        host === '0.0.0.0' ||
        host === '::1' ||
        host.endsWith('.local') ||
        host.endsWith('.internal')
      ) {
        return false;
      }
      // Block private/link-local IPv4 ranges (RFC1918, loopback, cloud metadata 169.254.x.x)
      const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
      if (ipv4) {
        const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
        if (
          a === 0 ||
          a === 10 ||
          a === 127 ||
          (a === 169 && b === 254) ||
          (a === 172 && b >= 16 && b <= 31) ||
          (a === 192 && b === 168) ||
          (a === 100 && b >= 64 && b <= 127)
        ) {
          return false;
        }
      }
      // Block private/link-local IPv6 prefixes
      if (host.includes(':') && (host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80'))) {
        return false;
      }
      return true;
    } catch {
      return false;
    }
  }

  async fetchReadable(url: string, maxChars = 3500): Promise<string> {
    if (!this.isSafePublicUrl(url)) {
      this.logger.warn('SCRAPE_DOC', 'Blocked unsafe URL fetch attempt', { url });
      return '';
    }
    try {
      const res = await axios.get(url, {
        headers: { 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9' },
        timeout: 12000,
        maxRedirects: 3,
        maxContentLength: 5_000_000,
        responseType: 'text',
      });
      const $ = cheerio.load(res.data as string);
      $('script, style, nav, header, footer, noscript, iframe, svg, form, aside').remove();
      const main = $('main').text() || $('article').text() || $('body').text();
      return main.replace(/\s+/g, ' ').trim().slice(0, maxChars);
    } catch {
      return '';
    }
  }

  private extractKeywords(text: string): string[] {
    const words = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
    return words.filter((w) => w.length > 2 && !STOPWORDS.has(w));
  }

  private parseDuration(text?: string): number {
    if (!text) return 0;
    const parts = text.split(':').map(Number);
    if (parts.some(isNaN)) return 0;
    return parts.reduce((acc, n) => acc * 60 + n, 0);
  }

  private cleanTopicForSearch(topic: string): string {
    return topic
      .replace(/^(day|week|module|unit|phase|chapter|lesson)\s*\d+\s*[:\-–—.]\s*/i, '')
      .replace(/[^\p{L}\p{N}\s+#./-]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  private extractConciseSubject(goalTitle: string, category: string): string {
    const cleaned = goalTitle
      .replace(/\.(pdf|docx?|txt|md)$/i, '')
      .replace(/\b[A-Z]{2,5}[-_\s]?\d{2,4}[A-Z]?\b/g, ' ')
      .replace(/\b(syllabus|curriculum|roadmap|complete|comprehensive|mastery|course|semester|sem|unit|module|b\.?tech|m\.?tech|bca|mca|bsc|msc|year|part)\b/gi, ' ')
      .replace(/\b\d+\s*(days?|weeks?|months?)\b/gi, ' ')
      .replace(/[^\p{L}\p{N}\s+#./-]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return cleaned.split(/\s+/).filter(Boolean).slice(0, 4).join(' ') || category.trim();
  }

  private scoreCandidate(c: RawCandidate, cleanTopic: string, conciseSubject: string): number {
    const titleLower = c.title.toLowerCase();
    const topicLower = cleanTopic.toLowerCase();
    const textKeywords = new Set(this.extractKeywords(`${c.title} ${c.snippet || ''}`));
    const topicKeywords = this.extractKeywords(cleanTopic);
    const topicCoverage = topicKeywords.length > 0 ? topicKeywords.filter((w) => textKeywords.has(w)).length / topicKeywords.length : 0;
    const exactPhraseBonus = topicLower.length >= 4 && titleLower.includes(topicLower) ? 10 : 0;
    const subjectKeywords = this.extractKeywords(conciseSubject);
    const subjectBonus = subjectKeywords.length > 0 ? (subjectKeywords.filter((w) => textKeywords.has(w)).length / subjectKeywords.length) * 2.0 : 0;
    const isOverview = /\b(overview|introduction|intro|basics|fundamentals|getting started|full course|summary)\b/i.test(cleanTopic);
    const isMega = /\b(one shot|oneshot|full course|complete course|complete syllabus|marathon|in 1 video|in one video)\b/i.test(c.title);
    const compilationPenalty = !isOverview && isMega ? -3.0 : 0;
    const dur = c.durationSec;
    const durationScore = dur === 0 ? 0.2 : dur < 90 ? -6.0 : dur <= 240 ? 0.5 : dur <= 2700 ? 1.8 : dur <= 5400 ? 0.6 : !isOverview ? -2.0 : 0.4;
    const viewBonus = c.views > 0 ? Math.min(1.5, Math.log10(c.views + 1) / 5) : 0;
    return exactPhraseBonus + topicCoverage * 6.0 + subjectBonus + durationScore + viewBonus + compilationPenalty;
  }

  private extractRunsText(node: unknown): string {
    if (!node || typeof node !== 'object') return '';
    const n = node as { simpleText?: string; runs?: Array<{ text?: string }> };
    if (typeof n.simpleText === 'string') return n.simpleText.trim();
    if (Array.isArray(n.runs)) return n.runs.map((r) => r?.text || '').join('').trim();
    return '';
  }

  private collectVideoRenderers(node: unknown, out: RawCandidate[], seen: Set<string>, maxResults: number) {
    if (!node || typeof node !== 'object' || out.length >= maxResults) return;
    if (Array.isArray(node)) {
      for (const item of node) {
        if (out.length >= maxResults) break;
        this.collectVideoRenderers(item, out, seen, maxResults);
      }
      return;
    }
    const obj = node as Record<string, unknown>;
    if (obj.videoRenderer && typeof obj.videoRenderer === 'object') {
      const vr = obj.videoRenderer as Record<string, unknown>;
      const videoId = typeof vr.videoId === 'string' ? vr.videoId : '';
      const title = this.extractRunsText(vr.title);
      if (videoId && title && !seen.has(videoId)) {
        const lengthText = this.extractRunsText(vr.lengthText);
        const durationSec = this.parseDuration(lengthText);
        const isShort = /#shorts\b/i.test(title) || (durationSec > 0 && durationSec < 60);
        const isLive = !lengthText && /LIVE/i.test(this.extractRunsText(vr.thumbnailOverlays));
        if (!isShort && !isLive) {
          seen.add(videoId);
          const channel =
            this.extractRunsText(vr.ownerText) ||
            this.extractRunsText(vr.longBylineText) ||
            this.extractRunsText(vr.shortBylineText) ||
            undefined;
          const viewsText = this.extractRunsText(vr.viewCountText);
          const views = viewsText ? parseInt(viewsText.replace(/[^0-9]/g, ''), 10) || 0 : 0;
          const snippet = Array.isArray(vr.detailedMetadataSnippets)
            ? vr.detailedMetadataSnippets.map((s) => this.extractRunsText((s as any)?.snippetText)).filter(Boolean).join(' ')
            : this.extractRunsText(vr.descriptionSnippet) || undefined;
          out.push({ videoId, title, durationSec, views, channel, snippet });
        }
      }
    }
    for (const val of Object.values(obj)) {
      if (out.length >= maxResults) break;
      if (val && typeof val === 'object') this.collectVideoRenderers(val, out, seen, maxResults);
    }
  }

  private async fetchYouTubeCandidates(query: string, maxResults = 10): Promise<RawCandidate[]> {
    try {
      const res = await axios.get('https://www.youtube.com/results', {
        params: { search_query: query, sp: 'EgIQAQ%3D%3D' },
        headers: { 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9' },
        timeout: 12000,
        responseType: 'text',
      });
      const html = res.data as string;
      const seen = new Set<string>();
      const candidates: RawCandidate[] = [];
      const jsonMatch =
        html.match(/var\s+ytInitialData\s*=\s*(\{[\s\S]*?\});\s*<\/script>/) ||
        html.match(/window\["ytInitialData"\]\s*=\s*(\{[\s\S]*?\});/);
      if (jsonMatch?.[1]) {
        try {
          this.collectVideoRenderers(JSON.parse(jsonMatch[1]), candidates, seen, maxResults);
        } catch {}
      }
      if (candidates.length > 0) return candidates;

      const simpleRe = /"videoId":"([a-zA-Z0-9_-]{11})"[\s\S]{0,600}?"title":\{"runs":\[\{"text":"([^"]+)"/g;
      let sm: RegExpExecArray | null;
      while ((sm = simpleRe.exec(html)) && candidates.length < maxResults) {
        const [, videoId, rawTitle] = sm;
        if (seen.has(videoId)) continue;
        seen.add(videoId);
        candidates.push({
          videoId,
          title: rawTitle.replace(/\\u0026/g, '&').replace(/\\"/g, '"'),
          durationSec: 0,
          views: 0,
        });
      }
      return candidates;
    } catch {
      return [];
    }
  }

  private isKnownClash(category: string, goalTitle: string, videoTitle: string): boolean {
    const combined = `${category} ${goalTitle}`.toLowerCase();
    const vt = videoTitle.toLowerCase();
    const isTech = /cloud|programming|coding|software|web|data|devops|aws|azure|database|python|javascript|typescript|java|react|rust|golang|c\+\+/i.test(combined);
    if (isTech && /\b(upsc|ias|geography|ncert|rainfall|rainfalls|monsoon|cumulus|stratus|types of rain|atmosphere|civil services|gk in hindi|reaction video|minecraft|gameplay|walkthrough|let's play)\b/i.test(vt)) {
      return true;
    }
    return false;
  }

  private async formatVideoResult(candidate: RawCandidate): Promise<VideoResult> {
    const url = `https://www.youtube.com/watch?v=${candidate.videoId}`;
    let title = candidate.title;
    let channel = candidate.channel;
    try {
      const oembed = await axios.get('https://www.youtube.com/oembed', { params: { url, format: 'json' }, timeout: 6000 });
      title = oembed.data?.title || title;
      channel = oembed.data?.author_name || channel;
    } catch {}
    return {
      videoId: candidate.videoId,
      url,
      title,
      channel,
      thumbnail: `https://i.ytimg.com/vi/${candidate.videoId}/hqdefault.jpg`,
    };
  }

  async searchYouTube(topic: string, context: SearchVideoContext = {}): Promise<VideoResult | null> {
    const { goalTitle = '', phase = '', category = '', description = '', language = 'en', strictLanguage } = context;
    const lang = getLanguage(language);
    const cleanTopic = this.cleanTopicForSearch(topic) || topic.trim();
    const isRegional = Boolean(language && language !== 'en');
    const enforceStrictLang = strictLanguage ?? isRegional;
    const conciseSubject = this.extractConciseSubject(goalTitle, category);
    const needsAnchor = Boolean(conciseSubject && !cleanTopic.toLowerCase().includes(conciseSubject.toLowerCase()));

    const queries: string[] = [];
    if (isRegional) {
      queries.push(`"${cleanTopic}" in ${lang.name} tutorial`);
      if (needsAnchor) queries.push(`${conciseSubject} ${cleanTopic} ${lang.name} tutorial`);
      queries.push(`${cleanTopic} ${lang.name} explained`);
      if (lang.nativeName && lang.nativeName !== lang.name) queries.push(`${cleanTopic} ${lang.nativeName} tutorial`);
    } else {
      if (needsAnchor) {
        queries.push(`"${cleanTopic}" ${conciseSubject} tutorial`);
        queries.push(`${conciseSubject} ${cleanTopic} explained`);
      } else {
        queries.push(`"${cleanTopic}" tutorial`);
      }
      queries.push(`${cleanTopic} explained tutorial`);
      queries.push(`${cleanTopic} ${category || ''} tutorial`.trim());
    }

    const uniqueQueries = Array.from(new Set(queries.map((q) => q.replace(/\s+/g, ' ').trim()))).slice(0, 4);
    const candidateLists = await Promise.all(uniqueQueries.map((q) => this.fetchYouTubeCandidates(q, 10)));
    const seenIds = new Set<string>();
    const rawCandidates: RawCandidate[] = [];
    for (const list of candidateLists) {
      for (const c of list) {
        if (!seenIds.has(c.videoId) && !this.isKnownClash(category, goalTitle, c.title)) {
          seenIds.add(c.videoId);
          rawCandidates.push(c);
        }
      }
    }
    if (rawCandidates.length === 0) return null;

    const ranked = [...rawCandidates].sort(
      (a, b) => this.scoreCandidate(b, cleanTopic, conciseSubject) - this.scoreCandidate(a, cleanTopic, conciseSubject),
    );

    try {
      const top = ranked.slice(0, 15);
      const infos: VideoCandidateInfo[] = top.map((c, idx) => ({
        id: idx + 1,
        videoId: c.videoId,
        title: c.title,
        durationSec: c.durationSec,
        views: c.views,
        channel: c.channel,
        snippet: c.snippet,
      }));
      const decision = await this.ai.verifyAndSelectBestVideo(
        conciseSubject || goalTitle || cleanTopic,
        category,
        cleanTopic,
        description,
        infos,
        language,
        { phase, strictLanguage: enforceStrictLang },
      );
      if (decision && decision.selectedIndex >= 0 && decision.selectedIndex < top.length) {
        return await this.formatVideoResult(top[decision.selectedIndex]);
      }
      if (decision && decision.selectedIndex === -1) {
        if (enforceStrictLang) return null;
        return null;
      }
    } catch {}

    const topicKeywords = this.extractKeywords(cleanTopic);
    const scored = ranked
      .map((c) => {
        const words = new Set(this.extractKeywords(`${c.title} ${c.snippet || ''}`));
        const overlap = topicKeywords.filter((w) => words.has(w)).length;
        const rel = topicKeywords.length ? overlap / topicKeywords.length : 0;
        const langOk =
          !enforceStrictLang ||
          new RegExp(`\\b${lang.name}\\b|${lang.nativeName}`, 'i').test(`${c.title} ${c.channel || ''} ${c.snippet || ''}`);
        if (!langOk || rel < 0.35) return { c, score: -10 };
        return { c, score: this.scoreCandidate(c, cleanTopic, conciseSubject) };
      })
      .sort((a, b) => b.score - a.score);

    const best = scored[0];
    if (!best || best.score < 2.0) return null;
    return await this.formatVideoResult(best.c);
  }

  async searchDualYouTube(topic: string, context: SearchVideoContext = {}): Promise<DualVideoResult | null> {
    const { goalTitle = '', phase = '', category = '', description = '', language = 'en' } = context;
    const isRegional = Boolean(language && language !== 'en');
    const [globalVid, localizedVid] = await Promise.all([
      this.searchYouTube(topic, { goalTitle, phase, category, description, language: 'en', strictLanguage: false }),
      isRegional
        ? this.searchYouTube(topic, { goalTitle, phase, category, description, language, strictLanguage: true })
        : Promise.resolve(null),
    ]);
    if (!globalVid && !localizedVid) return null;
    const primary = isRegional && localizedVid ? localizedVid : (globalVid || localizedVid!);
    const activeType: 'global' | 'localized' = isRegional && localizedVid ? 'localized' : 'global';
    return {
      global: globalVid,
      localized: localizedVid,
      activeType,
      title: primary.title,
      url: primary.url,
      videoId: primary.videoId,
      thumbnail: primary.thumbnail,
      channel: primary.channel,
    };
  }

  async gatherSources(topic: string, options: GatherSourcesOptions = {}) {
    const { goalTitle = '', phase = '', category = '', description = '', language = 'en' } = options;
    const base = this.cleanTopicForSearch(topic) || topic.trim();
    const webQuery =
      goalTitle && !base.toLowerCase().includes(goalTitle.toLowerCase())
        ? `${goalTitle} ${base} tutorial`
        : `${base} ${category || 'tutorial'}`;

    const [docs, video] = await Promise.all([
      this.searchWeb(webQuery.trim(), 5),
      this.searchDualYouTube(topic.trim(), { goalTitle, phase, category, description, language }),
    ]);

    const topDocs = docs.slice(0, 2);
    const texts = await Promise.all(topDocs.map((d) => this.fetchReadable(d.url)));
    const snippets = topDocs.map((d, i) => ({ source: d.source, text: texts[i] })).filter((s) => s.text.length > 100);
    return { video, docs, snippets };
  }
}
