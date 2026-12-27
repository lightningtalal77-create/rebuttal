import { z } from "zod";
import { SKILLS } from "./presence";

export const LIMITS = {
  motion: 200,
  country: 60,
  rebuttal: 2000,
  body: 32_000,
  /** Below this many words there is nothing to judge, so no model is called. */
  minWords: 8,
  /** The user's own words for a point they add to the agenda. */
  point: 160,
  maxPoints: 5,
  /** One spoken sentence. */
  line: 600,
  /** Still frames for the AI review of body language. */
  maxStills: 6,
  stillsBody: 900_000,
  maxUserClaims: 6,
} as const;

export const OPPONENT_IDS = ["O1", "O2", "O3", "O4", "O5"] as const;
export const OpponentIdSchema = z.enum(OPPONENT_IDS);
export type OpponentId = z.infer<typeof OpponentIdSchema>;

export const SideSchema = z.enum(["for", "against"]);
export type Side = z.infer<typeof SideSchema>;

export const PersonaSchema = z.enum(["club", "champion"]);
export type Persona = z.infer<typeof PersonaSchema>;

export const EvidenceSchema = z.object({
  type: z.enum(["statistic", "example", "source", "analogy", "none"]),
  text: z.string().max(600),
  verifiable: z.boolean(),
});

export const ClaimSchema = z.object({
  id: z.string().regex(/^[OU][1-9]$/),
  speaker: z.enum(["opponent", "user"]),
  text: z.string().min(1).max(600),
  targets: z.array(z.string().max(3)).max(5),
  warrant: z.string().max(800).nullable(),
  evidence: EvidenceSchema,
});
export type Claim = z.infer<typeof ClaimSchema>;

/** An opponent claim also carries the lines actually spoken on stage. */
export const OpponentClaimSchema = ClaimSchema.extend({
  id: OpponentIdSchema,
  speaker: z.literal("opponent"),
  speech: z.string().min(1).max(1200),
});
export type OpponentClaim = z.infer<typeof OpponentClaimSchema>;

/** One thing the debate turns on, with the case each way. */
export const PointSchema = z.object({
  id: z.string().regex(/^P\d{1,3}$/),
  title: z.string().min(1).max(160),
  caseFor: z.string().min(1).max(700),
  caseAgainst: z.string().min(1).max(700),
  own: z.boolean(),
});
export type Point = z.infer<typeof PointSchema>;

export const OpeningSchema = z.object({
  steelman: z.string().max(1200),
  intro: z.string().max(800),
  claims: z
    .array(OpponentClaimSchema)
    .min(1)
    .max(OPPONENT_IDS.length)
    .refine((c) => c.every((x, i) => x.id === OPPONENT_IDS[i]), "Claims must be numbered in order"),
  closing: z.string().max(800),
  strongestClaimId: OpponentIdSchema,
});
export type Opening = z.infer<typeof OpeningSchema>;

export const ParseResultSchema = z.object({
  claims: z
    .array(
      ClaimSchema.extend({
        speaker: z.literal("user"),
        targets: z.array(OpponentIdSchema).max(5),
        quote: z.string().max(1200),
      }),
    )
    .max(LIMITS.maxUserClaims),
});
export type ParseResult = z.infer<typeof ParseResultSchema>;
export type UserClaim = ParseResult["claims"][number];

export const DimensionScoreSchema = z.object({
  score: z.number().int().min(0).max(4),
  quote: z.string(),
  rationale: z.string(),
  /** True when the judge's quote was not found in the rebuttal, so the score was thrown out. */
  discarded: z.boolean(),
});
export type DimensionScore = z.infer<typeof DimensionScoreSchema>;

export const DIMENSIONS = ["responsiveness", "logic", "evidence", "impact", "coverage"] as const;
export type Dimension = (typeof DIMENSIONS)[number];

export const FALLACY_TYPES = [
  "straw man",
  "false dilemma",
  "circular reasoning",
  "ad hominem",
  "appeal to authority",
  "slippery slope",
] as const;

export const FallacySchema = z.object({
  type: z.enum(FALLACY_TYPES),
  span: z.string().min(1),
  explanation: z.string().min(1),
});
export type Fallacy = z.infer<typeof FallacySchema>;

/** How one opposing point came out of the exchange: both arguments rated, and which was better. */
export const PointResultSchema = z.object({
  id: OpponentIdSchema,
  result: z.enum(["won", "contested", "lost", "unanswered"]),
  theirs: z.string(),
  yours: z.string(),
  why: z.string(),
  theirRating: z.number().int().min(0).max(10),
  yourRating: z.number().int().min(0).max(10),
  stronger: z.string(),
});
export type PointResult = z.infer<typeof PointResultSchema>;

export const ScoreSchema = z.object({
  points: z.array(PointResultSchema),
  responsiveness: DimensionScoreSchema,
  logic: DimensionScoreSchema,
  evidence: DimensionScoreSchema,
  impact: DimensionScoreSchema,
  coverage: DimensionScoreSchema,
  droppedClaimIds: z.array(OpponentIdSchema),
  fallacies: z.array(FallacySchema),
  verdict: z.string(),
  momentumDelta: z.number().int().min(-100).max(100),
  biggestStrength: z.string(),
  biggestMiss: z.string(),
  nextStep: z.string(),
});
export type Score = z.infer<typeof ScoreSchema>;

// Request bodies. Everything from the browser is re-validated on the server.

const clean = (max: number) =>
  z
    .string()
    // Strip control characters (keep newline and tab) before measuring.
    .transform((s) => s.replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, "").trim())
    .pipe(z.string().max(max, `Keep this under ${max.toLocaleString("en-US")} characters.`));

const motion = clean(LIMITS.motion).pipe(z.string().min(8, "Write a fuller motion, at least 8 characters."));

export const OpponentRequestSchema = z.object({
  motion,
  userSide: SideSchema,
  persona: PersonaSchema.default("club"),
  steelman: z.boolean().default(false),
  country: clean(LIMITS.country).default(""),
  /** The agenda. Empty means the opponent picks three points of its own. */
  points: z
    .array(clean(LIMITS.point).pipe(z.string().min(1)))
    .max(LIMITS.maxPoints)
    .default([]),
});
export type OpponentRequest = z.infer<typeof OpponentRequestSchema>;

export const PointsRequestSchema = z.object({
  motion,
  /** Set when the user adds a point of their own, otherwise a fresh agenda is written. */
  own: clean(LIMITS.point).pipe(z.string().min(3, "Say a little more about your point.")).optional(),
  existing: z.array(z.string().max(160)).max(24).default([]),
});
export type PointsRequest = z.infer<typeof PointsRequestSchema>;

export const ReviewRequestSchema = z.object({
  /** Empty unless the user agreed to share pictures, or the AI runs on their own computer. */
  stills: z
    .array(
      z.object({
        at: z.number().min(0).max(3600),
        jpeg: z
          .string()
          .max(200_000)
          .regex(/^[A-Za-z0-9+/]+=*$/),
      }),
    )
    .max(LIMITS.maxStills),
  skills: z.array(z.enum(SKILLS)).min(1).max(SKILLS.length),
  measured: z.string().max(4000),
  motion,
  rebuttal: clean(LIMITS.rebuttal),
});
export type ReviewRequest = z.infer<typeof ReviewRequestSchema>;

export const ReviewSchema = z.object({
  summary: z.string(),
  skills: z.partialRecord(z.enum(SKILLS), z.object({ analysis: z.string(), fix: z.string() })),
  moments: z.array(z.object({ at: z.number(), note: z.string() })),
  strength: z.string(),
  improve: z.string(),
});
export type Review = z.infer<typeof ReviewSchema>;

export const VoiceRequestSchema = z.object({ text: clean(LIMITS.line).pipe(z.string().min(1)) });

export const ParseRequestSchema = z.object({
  motion,
  userSide: SideSchema,
  opponentClaims: OpeningSchema.shape.claims,
  rebuttal: clean(LIMITS.rebuttal),
});
export type ParseRequest = z.infer<typeof ParseRequestSchema>;

export const ScoreRequestSchema = ParseRequestSchema.extend({
  strongestClaimId: OpponentIdSchema,
  userClaims: ParseResultSchema.shape.claims,
});
export type ScoreRequest = z.infer<typeof ScoreRequestSchema>;

/** Newline-delimited JSON frames sent by /api/opponent. */
export type OpeningDraft = {
  steelman?: string;
  intro?: string;
  claims: { id: OpponentId; text: string; speech: string }[];
  closing?: string;
};
export type OpponentFrame =
  { type: "draft"; draft: OpeningDraft } | { type: "done"; opening: Opening } | { type: "error"; message: string };
