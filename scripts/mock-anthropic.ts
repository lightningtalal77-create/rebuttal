/**
 * A stand-in for the Claude API that returns canned answers, for UI work and failure testing
 * without a key or spend. It says nothing about the quality of the real judge.
 *
 * Put one of these in a rebuttal to force a failure: [[badquote]] [[garbled]] [[down]]
 */
import { createServer } from "node:http";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const none = { type: "none", text: "", verifiable: false };

type Canned = {
  title: string;
  caseFor: string;
  caseAgainst: string;
  match: RegExp;
  headline: string;
  speech: string;
  warrant: string;
};
/** Only for the phone motion. Every other motion gets answers made from its own words. */
const PHONES: Canned[] = [
  {
    title: "Does it build self-control?",
    caseFor:
      "Canned: habits need structure first. When adults set the limit, students get hours of practice at focusing without the pull of a screen.",
    caseAgainst:
      "Canned: self-control is learned by using it. Take the phone away and the lesson is only postponed until nobody is there to teach it.",
    match: /self.?control|habit|practi[cs]e|temptation|willpower/i,
    headline: "A ban removes the chance to learn self-control",
    speech:
      "Students will carry phones for the rest of their lives. School is the one place where adults can coach them to put a phone away by choice. Ban it, and you postpone that lesson until nobody is there to teach it.",
    warrant: "Self-control is learned by practising it with guidance.",
  },
  {
    title: "Can families reach their children?",
    caseFor:
      "Canned: the school office can pass on any urgent message, and it checks that the news reaches a student safely and with an adult present.",
    caseAgainst:
      "Canned: many students travel alone or manage a health condition. Going through an office adds delay at the moment when speed counts.",
    match: /parent|famil|emergenc|office|contact/i,
    headline: "Phones keep families connected when it matters",
    speech:
      "Many students travel alone, look after siblings, or manage a health condition. A parent who can reach them directly is a real safeguard. Sending every message through a busy school office adds delay at the moment when speed counts.",
    warrant: "Direct contact is faster and more reliable than going through an office.",
  },
  {
    title: "Is it fair to enforce?",
    caseFor:
      "Canned: one clear rule for everyone is easier to apply fairly than a different judgement in every classroom.",
    caseAgainst: "Canned: teachers become phone inspectors, and some students are searched more than others.",
    match: /enforce|teacher|police|confiscat|unfair/i,
    headline: "Bans are enforced unfairly and cost teachers time",
    speech:
      "Somebody has to police this rule. Teachers become phone inspectors, lessons stop for confiscations, and some students are searched more than others. The rule meant to protect learning time ends up spending it.",
    warrant: "Every rule needs enforcement, and that takes class time.",
  },
  {
    title: "What happens to learning?",
    caseFor:
      "Canned: one buzzing phone pulls a whole table off task, so attention is something the class shares and has to protect together.",
    caseAgainst:
      "Canned: a phone is also a dictionary, a camera and a calculator, and a ban removes the tool along with the distraction.",
    match: /attention|focus|distract|learn/i,
    headline: "A ban throws out the tool with the distraction",
    speech:
      "A phone is a dictionary, a camera, and a calculator. Good teachers already use it that way. A ban removes the tool along with the distraction, and the lesson is poorer for it.",
    warrant: "The same device that distracts also helps.",
  },
];
const own = (title: string): Canned => ({
  title,
  caseFor: `Canned: the case for the motion on "${title}" would go here.`,
  caseAgainst: `Canned: the case against the motion on "${title}" would go here.`,
  match: new RegExp(title.match(/[a-z]{5,}/i)?.[0] ?? title.slice(0, 4), "i"),
  headline: `Canned: the motion fails on "${title}"`,
  speech: `You also asked about this point. ${title.replace(/[.?!]*$/, ".")} This is a canned answer, because the app is in test mode.`,
  warrant: "Canned.",
});

const tagged = (prompt: string, tag: string) =>
  new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(prompt)?.[1].trim() ?? "";
const agendaOf = (prompt: string) =>
  tagged(prompt, "agenda")
    .split("\n")
    .map((l) => l.replace(/^\d+\.\s*/, "").trim())
    .filter(Boolean);

/** The points of the round in play, so the canned judge can talk about the same ones. */
let table: Canned[] = PHONES.slice(0, 3);
const aboutPhones = (motion: string) => /phone/i.test(motion);
const questions = (motion: string) => {
  const idea = motion.replace(/^this house would /i, "");
  return [
    `Who gains if we ${idea}?`,
    `Is it fair to ${idea}?`,
    `Would it work to ${idea}?`,
    `What would it cost to ${idea}?`,
  ];
};

function opening(prompt: string) {
  const titles = agendaOf(prompt);
  const motion = tagged(prompt, "motion");
  const phones = aboutPhones(motion);
  table = titles.length
    ? titles.map((t) => (phones && PHONES.find((a) => a.title === t)) || own(t))
    : phones
      ? PHONES.slice(0, 3)
      : questions(motion).slice(0, 3).map(own);
  return {
    motionAccepted: true,
    declineReason: "",
    steelman: prompt.includes("steelman: In 40")
      ? `Canned: the best case for your side of "${motion}" would go here.`
      : "",
    intro: `Canned opening about this motion: ${motion}.`,
    claims: Object.fromEntries(
      table.map((c, i) => [
        `O${i + 1}`,
        { headline: c.headline, speech: c.speech, warrant: c.warrant, evidence: none },
      ]),
    ),
    closing: `Canned closing about this motion: ${motion}.`,
    strongestClaimId: "O1",
  };
}

function agenda(prompt: string) {
  const mine = tagged(prompt, "own_point");
  const seen = tagged(prompt, "already_on_agenda");
  const motion = tagged(prompt, "motion");
  const fresh = (aboutPhones(motion) ? PHONES : questions(motion).map(own)).filter((a) => !seen.includes(a.title));
  const round = seen.split("\n").length;
  const list = mine
    ? [own(mine)]
    : fresh.length
      ? fresh
      : [1, 2, 3, 4].map((n) => own(`Canned argument ${round + n}?`));
  return {
    accepted: !mine.includes("[[refuse]]"),
    declineReason: mine.includes("[[refuse]]") ? "Canned: that can't be argued both ways." : "",
    points: list.map(({ title, caseFor, caseAgainst }) => ({ title, caseFor, caseAgainst })),
  };
}

const sentences = (s: string) =>
  s
    .match(/[^.!?]+[.!?]*/g)
    ?.map((x) => x.trim())
    .filter((x) => x.length > 8) ?? [];

function parsed(rebuttal: string) {
  return {
    claims: sentences(rebuttal)
      .slice(0, 5)
      .map((text) => ({
        text,
        quote: text,
        targets: table.flatMap((c, i) => (c.match.test(text) ? [`O${i + 1}`] : [])),
        warrant: /because|since|so /i.test(text) ? text.split(/because|since|so /i)[1].trim() : null,
        evidence: /for example|in france|unesco/i.test(text) ? { type: "example", text, verifiable: true } : none,
      })),
  };
}

function judged(rebuttal: string) {
  const s = sentences(rebuttal);
  const pick = (i: number) =>
    rebuttal.includes("[[badquote]]") ? "words that were never said" : (s[i % s.length] ?? rebuttal);
  const slope = s.find((x) => /end up|before long|next thing/i.test(x));
  const results = [
    { better: "you", yourRating: 7, theirRating: 5 },
    { better: "even", yourRating: 6, theirRating: 6 },
    { better: "opponent", yourRating: 4, theirRating: 7 },
  ];
  return {
    points: Object.fromEntries(
      table.map((_, i) => [
        `O${i + 1}`,
        {
          theirs: "Canned: their reason holds only if nothing else changes, and they never show that.",
          yours: "Canned: you gave a reason that meets theirs, but left out how often it happens.",
          why: "Canned: the two arguments clash on the same question, and this is where the judge would compare the reasons and pick one.",
          ...results[i % 3],
          stronger: "Canned: add one checkable example and say who is better off.",
        },
      ]),
    ),
    responsiveness: { quote: pick(0), rationale: "Canned: you took on their point directly.", score: 3 },
    logic: { quote: pick(1), rationale: "Canned: the reason is stated, with one step missing.", score: 2 },
    evidence: { quote: pick(2), rationale: "Canned: one example is named.", score: 3 },
    impact: { quote: pick(3), rationale: "Canned: you said it matters without comparing.", score: 1 },
    fallacies: slope
      ? [
          {
            type: "slippery slope",
            span: slope,
            explanation: "Canned: each step needs its own reason. Show why one leads to the next.",
          },
        ]
      : [],
    winner: "you",
    verdict: "Canned: this is where the judge would say whose case was better and which argument decided it.",
    momentumDelta: 32,
    biggestStrength: "Canned: you answered their claim on its own terms instead of changing the subject.",
    biggestMiss: "Canned: you never said why your point outweighs theirs.",
    nextStep:
      'Canned: finish by comparing. Try: "Even if they are right about that, this matters more because it cannot be undone."',
  };
}

export function startMock(port: number) {
  return createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    if (req.method !== "POST" || !req.url?.startsWith("/v1/messages")) return void res.writeHead(404).end();
    const r = JSON.parse(body);

    // Be as strict as the real models about the settings they reject.
    if ("temperature" in r || ["any", "tool"].includes(r.tool_choice?.type)) {
      res.writeHead(400, { "content-type": "application/json" });
      return void res.end(
        JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: "unsupported setting" } }),
      );
    }
    const content = r.messages[0].content;
    const prompt: string = typeof content === "string" ? content : content.at(-1).text;
    const rebuttal = /<rebuttal>\n([\s\S]*)\n<\/rebuttal>/.exec(prompt)?.[1] ?? "";
    if (rebuttal.includes("[[down]]")) {
      res.writeHead(500, { "content-type": "application/json" });
      return void res.end(JSON.stringify({ type: "error", error: { type: "api_error", message: "mock outage" } }));
    }
    const data = r.system.includes("opposing speaker")
      ? opening(prompt)
      : r.system.includes("prepare the agenda")
        ? agenda(prompt)
        : r.system.includes("coach debaters")
          ? {
              skills: Object.fromEntries(
                [...prompt.matchAll(/^(\w+): rated/gm)].map((m) => [
                  m[1],
                  {
                    analysis: `Canned: what your ${m[1]} did for your argument.`,
                    fix: "Canned: one thing to practise.",
                  },
                ]),
              ),
              moments:
                prompt && Array.isArray(content) && content.length > 1
                  ? [{ still: 1, note: "Canned: a note on this picture." }]
                  : [],
              summary: "Canned: whether your delivery helped or hurt your argument, and why.",
              strength: "Canned: you keep your shoulders level.",
              improve: "Canned: bring your hands up into the frame when you make your main point.",
            }
          : r.system.includes("adjudicator")
            ? judged(rebuttal)
            : parsed(rebuttal);
    const text = rebuttal.includes("[[garbled]]") ? '{"claims": [' : JSON.stringify(data);
    const message = {
      id: "msg_mock",
      type: "message",
      role: "assistant",
      model: r.model,
      content: [] as unknown[],
      stop_reason: null as string | null,
      stop_sequence: null,
      usage: { input_tokens: 1, output_tokens: 1 },
    };
    if (!r.stream) {
      await sleep(1500);
      res.writeHead(200, { "content-type": "application/json" });
      return void res.end(JSON.stringify({ ...message, content: [{ type: "text", text }], stop_reason: "end_turn" }));
    }
    res.writeHead(200, { "content-type": "text/event-stream" });
    const send = (type: string, rest: object) =>
      res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...rest })}\n\n`);
    send("message_start", { message });
    send("content_block_start", { index: 0, content_block: { type: "text", text: "" } });
    for (let i = 0; i < text.length; i += 14) {
      send("content_block_delta", { index: 0, delta: { type: "text_delta", text: text.slice(i, i + 14) } });
      await sleep(30);
    }
    send("content_block_stop", { index: 0 });
    send("message_delta", { delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 1 } });
    send("message_stop", {});
    res.end();
  }).listen(port, "127.0.0.1");
}
