export const MOTIONS = [
  { topic: "School", text: "This house would ban phones during the school day" },
  { topic: "School", text: "This house would make homework optional" },
  { topic: "School", text: "This house would replace final exams with year-round coursework" },
  { topic: "Technology", text: "This house would let students use AI tools on graded essays" },
  { topic: "Technology", text: "This house would break up the largest technology companies" },
  { topic: "Technology", text: "This house would ban targeted advertising to under-18s" },
  { topic: "Environment", text: "This house would make city public transport free" },
  { topic: "Environment", text: "This house would expand nuclear power to fight climate change" },
  { topic: "Model UN", text: "This house would abolish the veto in the UN Security Council" },
  { topic: "Model UN", text: "This house would make wealthy nations pay for climate damage in poorer ones" },
] as const;

export const PREFIX = "This house would ";

/** Motions are shown as endings to "This house would", and custom ones can be typed either way. */
export const toMotion = (ending: string) => {
  const text = ending.trim().replace(/\s+/g, " ");
  return /^this house /i.test(text) ? text : PREFIX + text.replace(/^would /i, "");
};
