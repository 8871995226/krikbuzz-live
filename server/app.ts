import express from 'express';
import { z } from 'zod';
import type { BallEventType, PredictionBucket, UserRole } from '../shared/types.ts';
import { AiUnavailableError, type AiService } from './ai.ts';
import {
  ChatRateLimiter,
  createAuthMiddleware,
  hashPassword,
  signToken,
  verifyPassword,
  type AuthenticatedRequest,
} from './auth.ts';
import { buildMatchGroundTruth, isOverLocked } from './cricket.ts';
import type { KrikbuzzDb } from './db.ts';
import type { MatchSimulator } from './simulator.ts';
import type { MatchWsHub } from './wsHub.ts';

const signupSchema = z.object({
  email: z.string().email('Please provide a valid email address.'),
  password: z.string().min(6, 'Password must be at least 6 characters.'),
  name: z.string().trim().min(2, 'Name must be at least 2 characters.').max(60),
});

const loginSchema = z.object({
  email: z.string().email('Please provide a valid email address.'),
  password: z.string().min(1, 'Password is required.'),
});

const predictionSchema = z.object({
  innings: z.union([z.literal(1), z.literal(2)]),
  over: z.number().int().min(1).max(50),
  bucket: z.enum(['0-5', '6-10', '11+']),
});

const chatSchema = z.object({
  text: z.string().trim().min(1, 'Message cannot be empty.').max(280, 'Message must be 280 characters or fewer.'),
});

const askSchema = z.object({
  question: z.string().trim().min(2, 'Please enter a question.').max(300, 'Question is too long.'),
});

const simulateSchema = z
  .object({
    eventType: z
      .enum(['DOT', 'RUN', 'FOUR', 'SIX', 'WICKET', 'WIDE', 'NO_BALL'])
      .optional(),
    runs: z.number().int().min(0).max(6).optional(),
  })
  .optional();

const claimAdminSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8, 'Admin password must be at least 8 characters.'),
  name: z.string().trim().min(2).max(60),
});

const controlSchema = z.object({
  action: z.enum(['pause', 'resume', 'reset_cycle']),
});

export interface AppDependencies {
  db: KrikbuzzDb;
  wsHub: MatchWsHub;
  simulator: MatchSimulator;
  ai: AiService;
}

export function createApiApp({ db, wsHub, simulator, ai }: AppDependencies) {
  const app = express();
  app.use(express.json({ limit: '64kb' }));

  const { requireAuth, requireAdmin } = createAuthMiddleware(db);
  const chatRateLimiter = new ChatRateLimiter(5, 10_000);

  function envAdminConfigured(): boolean {
    return Boolean(
      process.env.ADMIN_EMAIL?.trim() && process.env.ADMIN_PASSCODE?.trim()
    );
  }

  // ---- Health ----
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  // ---- Auth ----
  app.post('/api/auth/signup', (req, res) => {
    const parsed = signupSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message ?? 'Invalid signup data.',
      });
      return;
    }

    const { email, password, name } = parsed.data;
    const normalizedEmail = email.trim().toLowerCase();
    const existing = db.findUserByEmail(normalizedEmail);
    if (existing) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    // Roles are assigned strictly server-side; client-supplied roles are ignored.
    const envAdminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
    const envAdminPasscode = process.env.ADMIN_PASSCODE?.trim();
    const isEnvAdmin =
      Boolean(envAdminEmail && envAdminPasscode) &&
      normalizedEmail === envAdminEmail &&
      password === envAdminPasscode;

    const role: UserRole = isEnvAdmin ? 'admin' : 'fan';
    const user = db.createUser({
      email: normalizedEmail,
      name,
      passwordHash: hashPassword(password),
      role,
    });
    const token = signToken(user);

    res.status(201).json({ token, user });
  });

  app.post('/api/auth/login', (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message ?? 'Invalid login credentials.',
      });
      return;
    }

    const { email, password } = parsed.data;
    const normalizedEmail = email.trim().toLowerCase();

    // Support direct login for env-configured admin credentials if set
    const envAdminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
    const envAdminPasscode = process.env.ADMIN_PASSCODE?.trim();
    let userRow = db.findUserByEmail(normalizedEmail);

    if (
      envAdminEmail &&
      envAdminPasscode &&
      normalizedEmail === envAdminEmail &&
      password === envAdminPasscode
    ) {
      if (!userRow) {
        const created = db.createUser({
          email: normalizedEmail,
          name: 'Match Admin',
          passwordHash: hashPassword(password),
          role: 'admin',
        });
        const token = signToken(created);
        res.json({ token, user: created });
        return;
      } else if (userRow.role !== 'admin') {
        const promoted = db.promoteUserToAdmin(userRow.id)!;
        const token = signToken(promoted);
        res.json({ token, user: promoted });
        return;
      }
    }

    if (!userRow || !verifyPassword(password, userRow.password_hash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const publicUser = {
      id: userRow.id,
      email: userRow.email,
      name: userRow.name,
      role: userRow.role,
      createdAt: userRow.created_at,
    };
    const token = signToken(publicUser);
    res.json({ token, user: publicUser });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ user: req.authUser });
  });

  app.get('/api/auth/admin-status', (_req, res) => {
    const adminExists = db.countAdmins() > 0;
    const envConfigured = envAdminConfigured();
    res.json({
      canClaimInitialAdmin: !adminExists && !envConfigured,
      adminConfigured: adminExists || envConfigured,
    });
  });

  // One-time secure first-run admin bootstrap when env credentials are not set
  app.post('/api/auth/claim-admin', (req, res) => {
    if (envAdminConfigured()) {
      res.status(403).json({
        error: 'Admin account is already managed via server environment configuration.',
      });
      return;
    }
    if (db.countAdmins() > 0) {
      res.status(409).json({
        error: 'An admin account already exists. Please log in with your admin credentials.',
      });
      return;
    }

    const parsed = claimAdminSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message ?? 'Invalid admin setup details.',
      });
      return;
    }

    const { email, password, name } = parsed.data;
    const existing = db.findUserByEmail(email);
    if (existing) {
      if (!verifyPassword(password, existing.password_hash)) {
        res.status(401).json({ error: 'Incorrect password for existing account.' });
        return;
      }
      const promoted = db.promoteUserToAdmin(existing.id)!;
      const token = signToken(promoted);
      res.status(200).json({ token, user: promoted });
      return;
    }

    const adminUser = db.createUser({
      email,
      name,
      passwordHash: hashPassword(password),
      role: 'admin',
    });
    const token = signToken(adminUser);
    res.status(201).json({ token, user: adminUser });
  });

  // ---- Matches & Balls ----
  app.get('/api/matches', (_req, res) => {
    const matches = db.listMatches().map((m) => ({
      ...m,
      connectedFans: wsHub.getConnectedCount(m.id),
    }));
    res.json({ matches });
  });

  app.get('/api/matches/:id', (req, res) => {
    const match = db.buildMatchSummary(req.params.id);
    if (!match) {
      res.status(404).json({ error: 'Match not found.' });
      return;
    }
    res.json({
      match,
      scoreboard: match.scoreboard,
      recentBalls: db.getRecentBalls(match.id, 30),
      leaderboard: db.getLeaderboard(match.id),
      chat: db.getChatMessages(match.id, 50),
      connectedFans: wsHub.getConnectedCount(match.id),
      aiConfigured: ai.isConfigured(),
    });
  });

  app.get('/api/matches/:id/balls', (req, res) => {
    const match = db.getMatchRow(req.params.id);
    if (!match) {
      res.status(404).json({ error: 'Match not found.' });
      return;
    }

    const rawSince = req.query.since;
    let sinceSeq = 0;
    if (rawSince !== undefined) {
      const parsed = Number(rawSince);
      if (!Number.isInteger(parsed) || parsed < 0) {
        res.status(400).json({ error: 'Query parameter "since" must be a non-negative integer.' });
        return;
      }
      sinceSeq = parsed;
    }

    const balls = db.getBallsSince(req.params.id, sinceSeq);
    res.json({ balls });
  });

  // ---- Predictions & Leaderboard ----
  app.post(
    '/api/matches/:id/predictions',
    requireAuth,
    (req: AuthenticatedRequest, res) => {
      const match = db.buildMatchSummary(req.params.id);
      if (!match) {
        res.status(404).json({ error: 'Match not found.' });
        return;
      }

      const parsed = predictionSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: parsed.error.issues[0]?.message ?? 'Invalid prediction payload.',
        });
        return;
      }

      const { innings, over, bucket } = parsed.data;
      if (over > match.maxOvers) {
        res.status(400).json({
          error: `Over must be between 1 and ${match.maxOvers}.`,
        });
        return;
      }

      const locked = isOverLocked(
        match.scoreboard.innings,
        match.scoreboard.currentOverNumber,
        match.scoreboard.currentOverStarted,
        innings,
        over
      );

      if (locked) {
        res.status(409).json({
          error: `Predictions for innings ${innings}, over ${over} are locked because the over has already started.`,
        });
        return;
      }

      try {
        const prediction = db.createPrediction({
          matchId: match.id,
          cycle: match.scoreboard.cycle,
          userId: req.authUser!.id,
          userName: req.authUser!.name,
          innings,
          over,
          bucket: bucket as PredictionBucket,
        });
        res.status(201).json({ prediction });
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (msg.includes('UNIQUE constraint')) {
          res.status(409).json({
            error: `You have already submitted a prediction for innings ${innings}, over ${over}.`,
          });
          return;
        }
        throw err;
      }
    }
  );

  app.get(
    '/api/matches/:id/predictions/me',
    requireAuth,
    (req: AuthenticatedRequest, res) => {
      const match = db.getMatchRow(req.params.id);
      if (!match) {
        res.status(404).json({ error: 'Match not found.' });
        return;
      }
      const predictions = db.getUserPredictions(match.id, req.authUser!.id);
      res.json({ predictions });
    }
  );

  app.get('/api/matches/:id/leaderboard', (req, res) => {
    const match = db.getMatchRow(req.params.id);
    if (!match) {
      res.status(404).json({ error: 'Match not found.' });
      return;
    }
    const leaderboard = db.getLeaderboard(match.id);
    res.json({ leaderboard });
  });

  // ---- Chat ----
  app.get('/api/matches/:id/chat', (req, res) => {
    const match = db.getMatchRow(req.params.id);
    if (!match) {
      res.status(404).json({ error: 'Match not found.' });
      return;
    }
    res.json({ messages: db.getChatMessages(match.id, 50) });
  });

  app.post(
    '/api/matches/:id/chat',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const match = db.getMatchRow(req.params.id);
      if (!match) {
        res.status(404).json({ error: 'Match not found.' });
        return;
      }

      const parsed = chatSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: parsed.error.issues[0]?.message ?? 'Invalid chat message.',
        });
        return;
      }

      // Enforce 5 messages per 10 seconds per user
      const limitResult = chatRateLimiter.check(req.authUser!.id);
      if (!limitResult.allowed) {
        res.setHeader(
          'Retry-After',
          String(Math.ceil(limitResult.retryAfterMs / 1000))
        );
        res.status(429).json({
          error: 'Rate limit exceeded. Maximum 5 messages per 10 seconds.',
          retryAfterMs: limitResult.retryAfterMs,
        });
        return;
      }

      // AI Moderation (blocks abusive messages with HTTP 422)
      let moderation;
      try {
        moderation = await ai.moderateChatMessage(parsed.data.text);
      } catch (err) {
        if (err instanceof AiUnavailableError) {
          res.status(err.statusCode).json({ error: err.message });
          return;
        }
        res.status(503).json({
          error: 'AI moderation service is temporarily unavailable.',
        });
        return;
      }

      if (moderation.blocked) {
        res.status(422).json({
          error: 'Message blocked by moderation.',
          reason: moderation.reason,
        });
        return;
      }

      const message = db.createChatMessage({
        matchId: match.id,
        userId: req.authUser!.id,
        userName: req.authUser!.name,
        userRole: req.authUser!.role,
        text: parsed.data.text,
      });

      wsHub.broadcastChat(match.id, message);
      res.status(201).json({ message });
    }
  );

  // ---- Ask the Match ----
  app.post('/api/matches/:id/ask', async (req, res) => {
    const match = db.buildMatchSummary(req.params.id);
    if (!match) {
      res.status(404).json({ error: 'Match not found.' });
      return;
    }

    const parsed = askSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message ?? 'Invalid question.',
      });
      return;
    }

    const cycleBalls = db.getCycleBalls(match.id, match.scoreboard.cycle);
    const groundTruth = buildMatchGroundTruth(
      match.scoreboard,
      match.title,
      match.venue,
      cycleBalls
    );

    try {
      const answer = await ai.answerMatchQuestion(
        parsed.data.question,
        groundTruth
      );
      res.json({ answer });
    } catch (err) {
      if (err instanceof AiUnavailableError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      res.status(503).json({
        error: 'Ask the match AI service is temporarily unavailable.',
      });
    }
  });

  // ---- Admin Simulation Controls ----
  app.post(
    '/api/matches/:id/simulate',
    requireAdmin,
    (req: AuthenticatedRequest, res) => {
      const match = db.getMatchRow(req.params.id);
      if (!match) {
        res.status(404).json({ error: 'Match not found.' });
        return;
      }

      const parsed = simulateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: parsed.error.issues[0]?.message ?? 'Invalid simulation input.',
        });
        return;
      }

      const { ball, match: updatedMatch } = simulator.simulateDelivery(
        match.id,
        parsed.data
          ? {
              eventType: parsed.data.eventType as BallEventType | undefined,
              runs: parsed.data.runs,
            }
          : undefined
      );

      res.status(201).json({
        ball,
        scoreboard: updatedMatch.scoreboard,
      });
    }
  );

  app.post(
    '/api/matches/:id/simulator/control',
    requireAdmin,
    (req: AuthenticatedRequest, res) => {
      const match = db.getMatchRow(req.params.id);
      if (!match) {
        res.status(404).json({ error: 'Match not found.' });
        return;
      }

      const parsed = controlSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid control action.' });
        return;
      }

      let updated;
      if (parsed.data.action === 'pause') {
        updated = db.setAutoSimulating(match.id, false);
      } else if (parsed.data.action === 'resume') {
        updated = db.setAutoSimulating(match.id, true);
      } else {
        updated = db.resetMatchCycle(match.id);
      }

      res.json({ match: updated });
    }
  );

  // Unknown API route 404
  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  return app;
}
