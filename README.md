# Rebuttal

Practise debating in a 3D assembly hall modelled on the United Nations. Pick a motion and a side, choose argument cards or make your own, and listen to an AI delegate make the other case. Then answer out loud. Rebuttal shows which points you won, which you left standing, and how you came across: eye contact, posture, hands, pace, pauses and tone.

Dropping an argument is the most common way to lose a debate without noticing. Here, every point you leave unanswered is counted as lost.

This is a student project. It is not affiliated with or endorsed by the United Nations.

## Run it

You need Node 20.12 or newer and a Claude API key from <https://platform.claude.com>.

No key yet? If [Ollama](https://ollama.com) is running on the same computer with a chat model installed, the app uses that instead, and the home screen says so. It is free and private, but slower and clearly weaker: a small model gets more facts wrong and judges less carefully.

```bash
npm install
cp .env.example .env.local     # then paste your key into ANTHROPIC_API_KEY
npm run dev                    # http://localhost:3000
```

| Command | What it does |
| --- | --- |
| `npm run dev` | Run the app |
| `npm run dev:mock` | Run the app with canned AI answers: no key, no cost. For UI work only. A yellow badge shows it is on. |
| `npm test` | Unit tests for scoring, microphone handling, delivery measurement, speech, track record, rate limiter and eval maths |
| `npm run eval` | Run the judge on `eval/rebuttals.csv` and write `eval/results.md` |
| `npm run typecheck`, `npm run build` | Type check, production build |

### Environment variables

| Name | Required | Default | Purpose |
| --- | --- | --- | --- |
| `ANTHROPIC_API_KEY` | Yes, unless you use Ollama | | Used only in server code, never sent to the browser |
| `MODEL_FAST` | No | `claude-sonnet-5-5` | Opponent and claim parser |
| `MODEL_JUDGE` | No | `claude-sonnet-5-5` | Judge |
| `LOCAL_MODEL` | No | largest installed, vision first | Which Ollama model to use when there is no Claude key |
| `LOCAL_AI` | No | on | Set to `off` to never use Ollama |
| `LOCAL_AI_URL` | No | `http://127.0.0.1:11434` | Where Ollama is |
| `RATE_LIMIT_MAX` | No | `45` | AI requests per IP per 10 minutes. A debate uses 4, plus 1 for each point you add and 1 for the body-language analysis if you spoke. |
| `VOICE` | No | on | Set to `off` to use the visitor's own browser for both speech recognition and the opponent's voice |
| `MODEL_CACHE` | No | `~/.cache/rebuttal` | Where the two speech models are kept |

The first start downloads two speech models in the background: one that hears you (about 660 MB) and the opponent's voice (about 325 MB). You can speak before the first is ready, and your words catch up. Until the second is ready, debates use the device's own voice.

## Deploy on Vercel

1. Push this repository to GitHub.
2. In Vercel, choose **Add New > Project** and import it. The detected Next.js settings are correct.
3. Add `ANTHROPIC_API_KEY` under **Environment Variables**, then deploy.
4. Set a monthly spend limit in the Claude Console. The rate limiter lives in each server's memory, so it slows abuse down but is not a hard cap.

5. Set `VOICE=off`. Speech recognition and the natural voice need a server that stays running, such as your own machine, a VM or a container. On Vercel the app falls back to the visitor's browser for both, which is less reliable: some browsers have no speech recognition. This has not been tried on Vercel yet.

The camera and voice input need HTTPS, which Vercel provides. They also work on `localhost`.

## How a debate works

1. `POST /api/points` deals four argument cards for the motion, with the case for and against each. The same route deals new ones, and writes both cases for a card you make. You choose up to five.
2. `POST /api/opponent` streams the opening, with one claim for each chosen point. `POST /api/voice` turns it into speech one sentence at a time, a few sentences ahead, so it plays without gaps. Captions follow the same audio clock, word by word.
3. You answer by voice or by typing. `POST /api/listen` turns each stretch of speech into words. With the camera on, body tracking runs in your browser.
4. `POST /api/parse` splits your answer into claims and links each to the points it answers.
5. `POST /api/score` compares the two arguments on each point, rates both out of 10, decides which is better and says why. It also gives an overall verdict and rates five skills.
6. `POST /api/review` explains your body-language and voice ratings: what each habit did for your argument, and what to practise. It gets the measurements. It gets up to six stills only if you agree, or if the AI runs on the computer you are using.

The AI routes use JSON-schema structured output and are checked again with zod. If validation fails, the call is retried once and then returns a readable error.

## How the microphone works

The browser records without gaps and cuts the sound at pauses. Each piece goes to [Parakeet TDT 0.6B v2](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v2), a speech recognition model by NVIDIA running on this app's own server, and stays in memory until its words come back. A slow or failed request delays words but does not lose them. When you stop, the whole speech is heard once more in long stretches, because words are easier to make out in context, and the text is corrected. If the microphone sends no sound, the app names it and lets you pick another.

Measured on recordings of real people, as the share of words wrong:

| Recordings | Parakeet (used) | Moonshine base (used before) |
| --- | --- | --- |
| Audiobook readers, 28 clips | 2.7% | 7.1% |
| The same with background noise (10 dB) | 4.5% | 19.4% |
| Business calls with many accents, 52 clips | 14.8% | 20.1% |
| The same with background noise (10 dB) | 18.1% | 33.6% |

The clips come from public samples of [LibriSpeech](https://huggingface.co/datasets/hf-internal-testing/librispeech_asr_dummy) and [Earnings-22](https://huggingface.co/datasets/distil-whisper/earnings22). Going through the app's own steps on the calls, cutting at pauses gave 16.7%, and the second listen brought it down to 14.5%. Some of the "wrong" words are only written differently, such as numbers. This is a small test, so your own voice and microphone may do better or worse. You can correct the text before you submit.

## How delivery is measured

Google's MediaPipe models find your face, shoulders and hands about 20 times a second, in a background thread in your browser. Before you speak, you look at the lens for about two and a half seconds. Everything is compared with that, so your desk, camera angle and build do not count against you.

| Reading | How it is worked out |
| --- | --- |
| Eye contact | Head direction plus eye direction, within about 10 degrees of where you looked when facing the lens |
| Posture | Time without a dropped shoulder, a sunken head or crossed arms |
| Hands | Clear gestures per minute, measured relative to the shoulders so swaying is not counted. Restless movement lowers it. |
| Steadiness | How much the shoulders drift within ten-second stretches |
| Pace, pauses, tone | Words a minute, silences, and how much the pitch moves |

Anything not seen clearly is marked as not measured instead of guessed.

**Checks so far.** These used public sample photos moved in known ways, not real speakers:

| Check | True value | Measured |
| --- | --- | --- |
| Shoulders level, live run through the whole app | 62% of the time | 62 to 63% |
| Shoulders level, second clip | 60% | 59% |
| Hand gestures in three clips | 0, 10 and 20 | 0, 10 and 20 |
| Swaying, and a restless hand | No gestures | No gestures, both flagged |

**Not yet checked:** real people on real webcams, eye contact with real glances away, and agreement with human coaches. The target ranges (such as 115 to 170 words a minute) are this app's own coaching guides, not a scientific standard. Ratings reach 7 or 8 out of 10 at the edge of the target range and 10 only near its middle. The AI explains the ratings but cannot change them. Please treat the delivery score as practice feedback. It should not be used to assess anyone.

### Privacy

- Camera video is never recorded or uploaded. Up to 24 small stills are kept in memory. Up to six are sent to Claude, and only if you tick the box or press the button. If the AI runs on the computer you are using, up to three are shown to it there, and nothing leaves the machine.
- The body-language and voice ratings are sent with your answer to the AI that explains them.
- Your speech goes to this app's own server to be turned into words, and is not stored. The opponent's voice is made there too. With `VOICE=off`, the browser's speech recognition is used instead, and it may send audio to the browser's maker.
- The motion, your points, your answer and any country you enter are sent to the Claude API, or to Ollama if there is no key.
- The track record stays in your browser, and you can delete it there.
- The tracking models are downloaded from Google and jsDelivr, so those services see a normal web request.

## How scoring works

**Each point is a contest of two arguments.** The judge writes down what your argument and your opponent's each prove and where they are weak, says which is better and why, and only then rates both out of 10. Code then checks that the story holds together:

- The better argument always has the higher rating. If the judge names one side but rates the other higher, the point is too close to call.
- A point you never answered is rated 0, whatever the judge says.
- If the written verdict names a different winner from the points, it is replaced by a summary of the points.

**The scorecard rates the whole speech.**

Five dimensions, each 0 to 4, for a total out of 20.

| Dimension | 0 | 2 | 4 | Decided by |
| --- | --- | --- | --- | --- |
| Answering them (responsiveness) | Ignores the opponent | Answers a weaker or side point | Directly answers the strongest claim | AI |
| Logic | Invalid or fallacious | Plausible, with gaps | Valid, with the reason stated | AI |
| Evidence | None | Vague, or a figure with no source | Specific and checkable | AI, capped in code |
| Weighing (impact) | None | Says it matters | Explains why it matters more than the opponent's points | AI |
| Coverage | | | | Code: `round(4 * answered / points)` |

The AI is not trusted on its own. [`lib/checks.ts`](lib/checks.ts) applies these rules in plain code:

- **Quotes must be real.** Every score above 0 needs an exact quote from your rebuttal. Only capital letters, spacing, dashes and curly quotes may differ. If a quote is not found, the judge runs once more. If it is still not found, that score is discarded and shown as "not scored".
- **Fallacy highlights must be real too.** A flagged span that is not in your text is removed.
- **No credit for uncheckable statistics.** Evidence is capped at 2 unless something in the rebuttal could be looked up. The app never says whether a fact is true.
- **Responsiveness is 0** if none of your claims answer anything.
- **Under 8 words** scores 0 without calling a model.
- **Momentum** is clamped to between -100 and 100.

### Known limits

- With a local model, the same rules apply but the judging is done one point at a time, the opponent's examples are not counted as evidence, and scores for the whole speech are held to the ratings of its arguments. In a small check it linked 30 of 34 sentence and argument pairs correctly, so now and then an answer is credited to the wrong point.
- The original design asked for temperature 0. Current Claude models reject that setting, so repeatability comes from the fixed schema, written anchors, low effort and the checks above. Two runs on the same text can still differ by a point.
- Coverage depends on the AI parser deciding which claims you answered.
- AI scores are practice feedback, not an official adjudication. See `eval/` for how to measure agreement with a human judge.
- Speech recognition is English only. It often leaves out "um" and "uh", so fillers are undercounted.
- The server turns one piece of speech into words at a time, so many people speaking at once will wait for each other.
- The 3D hall needs WebGL 2. Without it, the app works over a plain blue background. On a slow graphics chip it lowers the resolution.

## The five riskiest parts

| Risk | What was done |
| --- | --- |
| The judge invents a justification or inflates scores | Quote before score, exact-match check in code, one retry, then discard. Anchored rubric with no-inflation rules. Eval script to compare with a human. |
| A model call fails or returns bad JSON during a demo | Structured output, zod, one retry and readable errors. Your text stays in the box, and a retry after a scoring failure reuses the finished parse. |
| A public link drains the API key | Key is server-only. Per-IP rate limit, 2,000-character cap, request size caps, short rebuttals skip the model, and generation stops if the visitor leaves. A Console spend limit is still needed. |
| The round feels slow | The opening streams. Speech is prepared a few sentences ahead. |
| The microphone misses words | Recognition runs on the app's own server, with nothing dropped between pieces, retries, and a warning when no sound arrives. Text always works. The camera is optional. |

## Reused tools and assets

| Tool | Used for | Licence |
| --- | --- | --- |
| [Next.js](https://nextjs.org), [React](https://react.dev) | App and API routes | MIT |
| [Tailwind CSS](https://tailwindcss.com) | Styling | MIT |
| [Framer Motion](https://motion.dev) | Animation | MIT |
| [three.js](https://threejs.org) | The 3D assembly hall. All shapes are built in code, with no imported models. | MIT |
| [Parakeet TDT 0.6B v2](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v2) by NVIDIA, [ONNX version](https://huggingface.co/istupakov/parakeet-tdt-0.6b-v2-onnx) by Ilya Stupakov | Speech recognition | CC BY 4.0 |
| [ONNX Runtime](https://onnxruntime.ai) | Runs the speech recogniser | MIT |
| [MediaPipe Tasks Vision](https://github.com/google-ai-edge/mediapipe) | Face, body and hand tracking | Apache-2.0 |
| [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M), [kokoro-js](https://github.com/hexgrad/kokoro) | Opponent's voice | Apache-2.0 |
| [Transformers.js](https://github.com/huggingface/transformers.js) | Runs the opponent's voice | Apache-2.0 |
| [Recharts](https://recharts.org) | Radar and trend charts | MIT |
| [html-to-image](https://github.com/bubkoo/html-to-image) | Scorecard PNG | MIT |
| [zod](https://zod.dev), [partial-json](https://github.com/promplate/partial-json-parser-js) | Validation, reading JSON while it streams | MIT |
| [@anthropic-ai/sdk](https://github.com/anthropics/anthropic-sdk-typescript) | Claude API client | MIT |
| [TypeScript](https://www.typescriptlang.org), [tsx](https://tsx.is) | Language, running scripts and tests | Apache-2.0, MIT |
| [Noto Sans](https://fonts.google.com/noto/specimen/Noto+Sans), [Noto Serif Display](https://fonts.google.com/noto/specimen/Noto+Serif+Display) | Fonts | SIL OFL 1.1 |
| Web Speech API, Web Audio API | Backup dictation and voice, loudness and pitch | Built into the browser |

**Ideas studied, no code copied:** [PresentCoach](https://github.com/TanavG223/PresentCoach) (personal baseline and quality checks) and [AI Presenter](https://github.com/shixiang-liu/AI-Presenter) (in-browser tracking), both MIT.

**AI in the product:** Claude (Anthropic) writes the points and the opponent's case, parses the answer, judges it, and explains the body-language ratings. Without a key, a local Ollama model does the same jobs. MediaPipe does the tracking, Parakeet hears the speech, and Kokoro is the voice.

No images, templates or datasets from other people were used.
