import { GoogleGenAI } from '@google/genai';
import type { BallRecord } from '../shared/types.ts';

export class AiUnavailableError extends Error {
  public readonly statusCode: number;

  constructor(message: string, statusCode = 503) {
    super(message);
    this.name = 'AiUnavailableError';
    this.statusCode = statusCode;
  }
}

export interface ModerationResult {
  blocked: boolean;
  reason: string;
}

export interface AiService {
  isConfigured(): boolean;
  generateBallCommentary(ball: BallRecord, battingTeam: string, bowlingTeam: string): Promise<string>;
  moderateChatMessage(text: string): Promise<ModerationResult>;
  answerMatchQuestion(question: string, groundTruth: Record<string, unknown>): Promise<string>;
}

const DEFAULT_MODEL = 'gemini-helium';

function formatAiErrorMessage(error: unknown, fallback: string): string {
  const raw = error instanceof Error ? error.message : String(error ?? '');
  if (raw.includes('PERMISSION_DENIED') || raw.includes('API_KEY_INVALID') || raw.includes('401') || raw.includes('403')) {
    return 'AI service key is missing or invalid. Please check GEMINI_API_KEY in server configuration.';
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return 'AI service rate limit reached. Please retry in a few seconds.';
  }
  if (raw.includes('NOT_FOUND') || raw.includes('404')) {
    return 'Configured AI model is unavailable.';
  }
  return fallback;
}

export function createGeminiAiService(): AiService {
  function getClient(): GoogleGenAI {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey.trim().length === 0) {
      throw new AiUnavailableError(
        'AI service is unavailable because GEMINI_API_KEY is not configured on the server.'
      );
    }
    return new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }

  return {
    isConfigured(): boolean {
      return Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0);
    },

    async generateBallCommentary(
      ball: BallRecord,
      battingTeam: string,
      bowlingTeam: string
    ): Promise<string> {
      const ai = getClient();
      const singleBallData = {
        overLabel: ball.overLabel,
        innings: ball.innings,
        battingTeam,
        bowlingTeam,
        bowler: ball.bowler,
        batter: ball.batter,
        eventType: ball.eventType,
        runsOffBat: ball.runsOffBat,
        extraRuns: ball.extraRuns,
        totalBallRuns: ball.totalBallRuns,
        scoreAfter: `${ball.scoreRuns}/${ball.scoreWickets}`,
      };

      try {
        const interaction = await ai.interactions.create({
          model: DEFAULT_MODEL,
          system_instruction:
            'You are a crisp television cricket commentator. Write exactly ONE vivid sentence (maximum 22 words) describing ONLY the single ball JSON provided. Never invent prior balls, match history, stadium weather, shot speeds, player career records, or future predictions. Plain text only, no quotes, no hashtags, no emojis.',
          input: `Describe this delivery:\n${JSON.stringify(singleBallData)}`,
          generation_config: { thinking_level: 'minimal' },
          store: false,
        });
        const text = (interaction.output_text ?? '').replace(/\s+/g, ' ').trim();
        if (!text) {
          throw new AiUnavailableError('AI commentary returned an empty response.');
        }
        return text;
      } catch (err) {
        if (err instanceof AiUnavailableError) throw err;
        throw new AiUnavailableError(
          formatAiErrorMessage(err, 'AI commentary is temporarily unavailable.')
        );
      }
    },

    async moderateChatMessage(text: string): Promise<ModerationResult> {
      const ai = getClient();
      try {
        const interaction = await ai.interactions.create({
          model: DEFAULT_MODEL,
          system_instruction:
            'You are a strict real-time sports fan chat moderator. Decide if the user message is abusive and must be blocked. Block profanity, slurs, hate speech, harassment, threats, sexual content, or personal attacks in English, Hindi, or Hinglish. Allow normal sports banter, cheering, cricket criticism of plays, and friendly questions.',
          input: `Moderate this fan chat message:\n${JSON.stringify({ message: text })}`,
          generation_config: { thinking_level: 'minimal' },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                blocked: { type: 'boolean' },
                reason: { type: 'string' },
              },
              required: ['blocked', 'reason'],
            },
          },
          store: false,
        });

        const rawJson = (interaction.output_text ?? '').trim();
        const parsed = JSON.parse(rawJson) as { blocked?: boolean; reason?: string };
        return {
          blocked: Boolean(parsed.blocked),
          reason:
            typeof parsed.reason === 'string' && parsed.reason.trim().length > 0
              ? parsed.reason.trim()
              : parsed.blocked
                ? 'Contains abusive or inappropriate language.'
                : 'Accepted',
        };
      } catch (err) {
        if (err instanceof AiUnavailableError) throw err;
        throw new AiUnavailableError(
          formatAiErrorMessage(err, 'AI moderation service is temporarily unavailable.')
        );
      }
    },

    async answerMatchQuestion(
      question: string,
      groundTruth: Record<string, unknown>
    ): Promise<string> {
      const ai = getClient();
      try {
        const interaction = await ai.interactions.create({
          model: DEFAULT_MODEL,
          system_instruction:
            'You are the Krikbuzz Live Match Analyst. Answer the fan question using ONLY the exact numbers and facts in the MATCH_DATA JSON below. NEVER invent statistics, player careers, toss results, weather, pitch reports, crowd attendance, or future outcomes. If the stored match data cannot answer the question, reply plainly: "The stored match data does not have enough information to answer that." Keep answers concise (1 to 3 sentences).',
          input: `MATCH_DATA:\n${JSON.stringify(groundTruth)}\n\nQUESTION: ${question}`,
          generation_config: { thinking_level: 'low' },
          store: false,
        });

        const answer = (interaction.output_text ?? '').trim();
        if (!answer) {
          throw new AiUnavailableError('AI match analyst returned an empty response.');
        }
        return answer;
      } catch (err) {
        if (err instanceof AiUnavailableError) throw err;
        throw new AiUnavailableError(
          formatAiErrorMessage(err, 'AI Ask the Match service is temporarily unavailable.')
        );
      }
    },
  };
}
