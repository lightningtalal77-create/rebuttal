import type { Skill } from "./presence";
import type { Dimension } from "./types";

export const SKILL_LABEL: Record<Skill, string> = {
  eyes: "Eye contact",
  posture: "Posture",
  hands: "Hands",
  steadiness: "Steadiness",
  pace: "Pace",
  pauses: "Pauses",
  tone: "Tone",
};
export const DIMENSION_LABEL: Record<Dimension, string> = {
  responsiveness: "Answering them",
  logic: "Logic",
  evidence: "Evidence",
  impact: "Weighing",
  coverage: "Coverage",
};
