import type {
  BallEventType,
  BallRecord,
  PredictionBucket,
  Scoreboard,
} from '../shared/types.ts';

export const BUCKET_ORDER: PredictionBucket[] = ['0-5', '6-10', '11+'];

export function formatOvers(legalBalls: number): string {
  const safeBalls = Math.max(0, Math.floor(legalBalls));
  const completedOvers = Math.floor(safeBalls / 6);
  const ballsInCurrent = safeBalls % 6;
  return `${completedOvers}.${ballsInCurrent}`;
}

export function calculateRunRate(runs: number, legalBalls: number): number {
  if (legalBalls <= 0) return 0;
  return Number((runs / (legalBalls / 6)).toFixed(2));
}

export function isLegalDelivery(eventType: BallEventType): boolean {
  return eventType !== 'WIDE' && eventType !== 'NO_BALL';
}

export function getBucketForRuns(runs: number): PredictionBucket {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

export function scorePrediction(
  predicted: PredictionBucket,
  actualRuns: number
): { actualBucket: PredictionBucket; points: number } {
  const actualBucket = getBucketForRuns(actualRuns);
  const predictedIdx = BUCKET_ORDER.indexOf(predicted);
  const actualIdx = BUCKET_ORDER.indexOf(actualBucket);
  const diff = Math.abs(predictedIdx - actualIdx);
  if (diff === 0) return { actualBucket, points: 10 };
  if (diff === 1) return { actualBucket, points: 3 };
  return { actualBucket, points: 0 };
}

export function isOverLocked(
  currentInnings: number,
  currentOverNumber: number,
  currentOverStarted: boolean,
  targetInnings: number,
  targetOver: number
): boolean {
  if (targetInnings < currentInnings) return true;
  if (targetInnings > currentInnings) return false;
  if (targetOver < currentOverNumber) return true;
  if (targetOver === currentOverNumber) return currentOverStarted;
  return false;
}

export interface ComputedBallOutcome {
  eventType: BallEventType;
  runsOffBat: number;
  extraRuns: number;
  totalBallRuns: number;
  isLegal: boolean;
  isWicket: boolean;
}

export const TEAM_LINEUPS: Record<
  string,
  { batters: string[]; bowlers: string[] }
> = {
  'India XI': {
    batters: [
      'A. Sharma',
      'R. Verma',
      'K. Nair',
      'S. Iyer',
      'D. Patel',
      'M. Jadeja',
      'R. Ashwin',
      'P. Singh',
      'N. Rana',
      'B. Kumar',
      'J. Yadav',
    ],
    bowlers: [
      'J. Bumrah',
      'A. Deep',
      'K. Kuldeep',
      'S. Thakur',
      'M. Siraj',
    ],
  },
  'Australia XI': {
    batters: [
      'T. Head',
      'M. Marsh',
      'S. Smith',
      'G. Maxwell',
      'J. Inglis',
      'C. Green',
      'M. Stoinis',
      'P. Cummins',
      'M. Starc',
      'A. Zampa',
      'J. Hazlewood',
    ],
    bowlers: [
      'P. Cummins',
      'M. Starc',
      'J. Hazlewood',
      'A. Zampa',
      'M. Stoinis',
    ],
  },
  'England XI': {
    batters: [
      'P. Salt',
      'J. Buttler',
      'J. Root',
      'H. Brook',
      'L. Livingstone',
      'S. Curran',
      'M. Ali',
      'C. Woakes',
      'A. Rashid',
      'M. Wood',
      'J. Archer',
    ],
    bowlers: ['J. Archer', 'M. Wood', 'A. Rashid', 'C. Woakes', 'S. Curran'],
  },
  'South Africa XI': {
    batters: [
      'Q. de Kock',
      'R. Hendricks',
      'A. Markram',
      'H. Klaasen',
      'D. Miller',
      'T. Stubbs',
      'M. Jansen',
      'K. Rabada',
      'A. Nortje',
      'K. Maharaj',
      'L. Ngidi',
    ],
    bowlers: ['K. Rabada', 'A. Nortje', 'M. Jansen', 'K. Maharaj', 'L. Ngidi'],
  },
};

export function pickPlayers(
  battingTeam: string,
  bowlingTeam: string,
  wickets: number,
  overNumber: number
): { batter: string; bowler: string } {
  const battingSquad = TEAM_LINEUPS[battingTeam]?.batters ?? [
    'Batter 1',
    'Batter 2',
    'Batter 3',
  ];
  const bowlingSquad = TEAM_LINEUPS[bowlingTeam]?.bowlers ?? [
    'Bowler 1',
    'Bowler 2',
    'Bowler 3',
  ];
  const batter = battingSquad[Math.min(wickets, battingSquad.length - 1)];
  const bowler = bowlingSquad[(Math.max(1, overNumber) - 1) % bowlingSquad.length];
  return { batter, bowler };
}

export function generateRandomDelivery(rng = Math.random): ComputedBallOutcome {
  const roll = rng();
  if (roll < 0.28) {
    return {
      eventType: 'DOT',
      runsOffBat: 0,
      extraRuns: 0,
      totalBallRuns: 0,
      isLegal: true,
      isWicket: false,
    };
  }
  if (roll < 0.56) {
    return {
      eventType: 'RUN',
      runsOffBat: 1,
      extraRuns: 0,
      totalBallRuns: 1,
      isLegal: true,
      isWicket: false,
    };
  }
  if (roll < 0.68) {
    return {
      eventType: 'RUN',
      runsOffBat: 2,
      extraRuns: 0,
      totalBallRuns: 2,
      isLegal: true,
      isWicket: false,
    };
  }
  if (roll < 0.71) {
    return {
      eventType: 'RUN',
      runsOffBat: 3,
      extraRuns: 0,
      totalBallRuns: 3,
      isLegal: true,
      isWicket: false,
    };
  }
  if (roll < 0.83) {
    return {
      eventType: 'FOUR',
      runsOffBat: 4,
      extraRuns: 0,
      totalBallRuns: 4,
      isLegal: true,
      isWicket: false,
    };
  }
  if (roll < 0.90) {
    return {
      eventType: 'SIX',
      runsOffBat: 6,
      extraRuns: 0,
      totalBallRuns: 6,
      isLegal: true,
      isWicket: false,
    };
  }
  if (roll < 0.95) {
    return {
      eventType: 'WICKET',
      runsOffBat: 0,
      extraRuns: 0,
      totalBallRuns: 0,
      isLegal: true,
      isWicket: true,
    };
  }
  if (roll < 0.98) {
    return {
      eventType: 'WIDE',
      runsOffBat: 0,
      extraRuns: 1,
      totalBallRuns: 1,
      isLegal: false,
      isWicket: false,
    };
  }
  return {
    eventType: 'NO_BALL',
    runsOffBat: 0,
    extraRuns: 1,
    totalBallRuns: 1,
    isLegal: false,
    isWicket: false,
  };
}

export function buildForcedDelivery(
  eventType: BallEventType,
  runsOverride?: number
): ComputedBallOutcome {
  switch (eventType) {
    case 'DOT':
      return {
        eventType: 'DOT',
        runsOffBat: 0,
        extraRuns: 0,
        totalBallRuns: 0,
        isLegal: true,
        isWicket: false,
      };
    case 'FOUR':
      return {
        eventType: 'FOUR',
        runsOffBat: 4,
        extraRuns: 0,
        totalBallRuns: 4,
        isLegal: true,
        isWicket: false,
      };
    case 'SIX':
      return {
        eventType: 'SIX',
        runsOffBat: 6,
        extraRuns: 0,
        totalBallRuns: 6,
        isLegal: true,
        isWicket: false,
      };
    case 'WICKET':
      return {
        eventType: 'WICKET',
        runsOffBat: 0,
        extraRuns: 0,
        totalBallRuns: 0,
        isLegal: true,
        isWicket: true,
      };
    case 'WIDE': {
      const extra =
        runsOverride && runsOverride >= 1 && runsOverride <= 5 ? runsOverride : 1;
      return {
        eventType: 'WIDE',
        runsOffBat: 0,
        extraRuns: extra,
        totalBallRuns: extra,
        isLegal: false,
        isWicket: false,
      };
    }
    case 'NO_BALL': {
      const bat =
        runsOverride && runsOverride >= 0 && runsOverride <= 6 ? runsOverride : 0;
      return {
        eventType: 'NO_BALL',
        runsOffBat: bat,
        extraRuns: 1,
        totalBallRuns: 1 + bat,
        isLegal: false,
        isWicket: false,
      };
    }
    case 'RUN':
    default: {
      const safeRuns =
        runsOverride && runsOverride >= 1 && runsOverride <= 3 ? runsOverride : 1;
      return {
        eventType: 'RUN',
        runsOffBat: safeRuns,
        extraRuns: 0,
        totalBallRuns: safeRuns,
        isLegal: true,
        isWicket: false,
      };
    }
  }
}

export function ballBadgeText(ball: Pick<BallRecord, 'eventType' | 'totalBallRuns' | 'runsOffBat'>): string {
  switch (ball.eventType) {
    case 'WICKET':
      return 'W';
    case 'WIDE':
      return ball.totalBallRuns > 1 ? `${ball.totalBallRuns}wd` : 'WD';
    case 'NO_BALL':
      return ball.runsOffBat > 0 ? `${ball.totalBallRuns}nb` : 'NB';
    case 'FOUR':
      return '4';
    case 'SIX':
      return '6';
    case 'DOT':
      return '0';
    default:
      return String(ball.totalBallRuns);
  }
}

export function computeScoreboardFromBalls(params: {
  matchId: string;
  teamA: string;
  teamB: string;
  maxOvers: number;
  cycle: number;
  currentInnings: 1 | 2;
  innings1Runs: number | null;
  innings1Wickets: number | null;
  innings1LegalBalls: number | null;
  cycleBalls: BallRecord[];
  lastStatusText: string;
}): Scoreboard {
  const {
    teamA,
    teamB,
    maxOvers,
    cycle,
    currentInnings,
    innings1Runs,
    innings1Wickets,
    innings1LegalBalls,
    cycleBalls,
    lastStatusText,
  } = params;

  const battingTeam = currentInnings === 1 ? teamA : teamB;
  const bowlingTeam = currentInnings === 1 ? teamB : teamA;

  const inningsBalls = cycleBalls.filter((b) => b.innings === currentInnings);
  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;
  let extras = 0;

  for (const ball of inningsBalls) {
    runs += ball.totalBallRuns;
    extras += ball.extraRuns;
    if (ball.eventType === 'WICKET') wickets += 1;
    if (ball.isLegal) legalBalls += 1;
  }

  const overs = formatOvers(legalBalls);
  const runRate = calculateRunRate(runs, legalBalls);
  const currentOverNumber = Math.floor(legalBalls / 6) + 1;

  // An over is started (locked) if ANY delivery — legal OR extra — has been recorded for it
  const currentOverBalls = inningsBalls.filter(
    (b) => b.over === currentOverNumber
  );
  const currentOverStarted = currentOverBalls.length > 0;
  const nextPredictableOver = currentOverStarted
    ? currentOverNumber + 1
    : currentOverNumber;

  const { batter, bowler } = pickPlayers(
    battingTeam,
    bowlingTeam,
    wickets,
    currentOverNumber
  );

  const innings1Summary =
    innings1Runs !== null && innings1Wickets !== null && innings1LegalBalls !== null
      ? `${teamA} ${innings1Runs}/${innings1Wickets} (${formatOvers(innings1LegalBalls)})`
      : null;

  const target =
    currentInnings === 2 && innings1Runs !== null ? innings1Runs + 1 : null;

  const lastSix = inningsBalls.slice(-6).map((b) => ballBadgeText(b));

  return {
    innings: currentInnings,
    battingTeam,
    bowlingTeam,
    runs,
    wickets,
    legalBalls,
    overs,
    runRate,
    target,
    innings1Summary,
    statusText: lastStatusText,
    cycle,
    lastSix,
    currentOverNumber,
    currentOverStarted,
    nextPredictableOver,
    currentBatter: batter,
    currentBowler: bowler,
    extras,
    maxOvers,
  };
}

export function buildMatchGroundTruth(
  scoreboard: Scoreboard,
  matchTitle: string,
  venue: string,
  cycleBalls: BallRecord[]
) {
  const batterStats = new Map<
    string,
    { runs: number; balls: number; fours: number; sixes: number; out: boolean }
  >();
  const bowlerStats = new Map<
    string,
    { legalBalls: number; runsConceded: number; wickets: number; extras: number }
  >();
  const overBreakdown = new Map<string, { innings: number; over: number; runs: number; wickets: number; legalBalls: number }>();

  let foursTotal = 0;
  let sixesTotal = 0;
  let widesTotal = 0;
  let noBallsTotal = 0;

  for (const b of cycleBalls) {
    if (b.eventType === 'FOUR') foursTotal += 1;
    if (b.eventType === 'SIX') sixesTotal += 1;
    if (b.eventType === 'WIDE') widesTotal += 1;
    if (b.eventType === 'NO_BALL') noBallsTotal += 1;

    const bat = batterStats.get(b.batter) ?? {
      runs: 0,
      balls: 0,
      fours: 0,
      sixes: 0,
      out: false,
    };
    bat.runs += b.runsOffBat;
    if (b.eventType !== 'WIDE') bat.balls += 1;
    if (b.eventType === 'FOUR') bat.fours += 1;
    if (b.eventType === 'SIX') bat.sixes += 1;
    if (b.eventType === 'WICKET') bat.out = true;
    batterStats.set(b.batter, bat);

    const bowl = bowlerStats.get(b.bowler) ?? {
      legalBalls: 0,
      runsConceded: 0,
      wickets: 0,
      extras: 0,
    };
    if (b.isLegal) bowl.legalBalls += 1;
    bowl.runsConceded += b.totalBallRuns;
    bowl.extras += b.extraRuns;
    if (b.eventType === 'WICKET') bowl.wickets += 1;
    bowlerStats.set(b.bowler, bowl);

    const overKey = `I${b.innings}-O${b.over}`;
    const ob = overBreakdown.get(overKey) ?? {
      innings: b.innings,
      over: b.over,
      runs: 0,
      wickets: 0,
      legalBalls: 0,
    };
    ob.runs += b.totalBallRuns;
    if (b.eventType === 'WICKET') ob.wickets += 1;
    if (b.isLegal) ob.legalBalls += 1;
    overBreakdown.set(overKey, ob);
  }

  return {
    matchTitle,
    venue,
    currentCycle: scoreboard.cycle,
    status: scoreboard.statusText,
    currentScoreboard: {
      innings: scoreboard.innings,
      battingTeam: scoreboard.battingTeam,
      bowlingTeam: scoreboard.bowlingTeam,
      runs: scoreboard.runs,
      wickets: scoreboard.wickets,
      overs: scoreboard.overs,
      runRate: scoreboard.runRate,
      extras: scoreboard.extras,
      target: scoreboard.target,
      innings1Summary: scoreboard.innings1Summary,
    },
    totalsInCurrentCycle: {
      deliveriesRecorded: cycleBalls.length,
      fours: foursTotal,
      sixes: sixesTotal,
      wides: widesTotal,
      noBalls: noBallsTotal,
    },
    batters: Array.from(batterStats.entries()).map(([name, s]) => ({
      name,
      runs: s.runs,
      ballsFaced: s.balls,
      fours: s.fours,
      sixes: s.sixes,
      dismissed: s.out,
    })),
    bowlers: Array.from(bowlerStats.entries()).map(([name, s]) => ({
      name,
      overs: formatOvers(s.legalBalls),
      runsConceded: s.runsConceded,
      wickets: s.wickets,
      extras: s.extras,
    })),
    overByOver: Array.from(overBreakdown.values()),
    recentBalls: cycleBalls.slice(-18).map((b) => ({
      seq: b.seq,
      over: b.overLabel,
      innings: b.innings,
      event: b.eventType,
      runs: b.totalBallRuns,
      batter: b.batter,
      bowler: b.bowler,
      scoreAfter: `${b.scoreRuns}/${b.scoreWickets}`,
    })),
  };
}
