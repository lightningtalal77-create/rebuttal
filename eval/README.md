# Checking the judge against a human

The goal is to find out how far the AI's scores are from those of someone who knows debate.

1. Give your rater `rebuttals.csv`, the openings in `openings.json` and the rubric below. **Do not show them any AI scores first.**
2. They fill in the five `human_score_` columns with 0 to 4. Blank cells are skipped.
3. Run `npm run eval`. It writes `results.md`.

To add rows, use a new `rebuttal_id` and paste the rebuttal. For a new motion, run `npm run eval -- --prepare` first: it writes one fixed opponent opening into `openings.json`, with the user arguing **for** the motion. Your rater has to read that opening before scoring, because responsiveness and coverage depend on it.

Aim for at least 10 rebuttals. With only the 6 samples, a correlation means very little.

Each row makes two model calls, or three if a quote fails its check.

## Rubric for the human rater

| | 0 | 1 | 2 | 3 | 4 |
| --- | --- | --- | --- | --- | --- |
| Responsiveness | Ignores the opponent | between | Answers a weaker or side point | between | Directly answers the strongest claim (`strongestClaimId`) |
| Logic | Invalid or fallacious | between | Plausible, with gaps | between | Valid, with the reason stated |
| Evidence | None | between | Vague, or a figure with no source | between | Specific and checkable. Do not judge whether it is true. |
| Impact | No weighing | between | Says it matters | between | Explains why it matters more than the opponent's points |
| Coverage | 0 of 3 claims answered | 1 of 3 | | 2 of 3 | 3 of 3 |

## The samples

Written to vary in quality so you can see quickly whether the judge reacts as it should. `results.md` ends with a pass or fail for each expectation.

| Row | Expected |
| --- | --- |
| S1-strong | Highest total, no fallacies |
| S2-weak | Low: assertion without reasons |
| S3-fallacy-heavy | Several fallacies flagged |
| S4-off-topic | 0 for responsiveness and coverage |
| S5-evidence-free | Good logic, evidence of 0 or 1 |
| S6-dropped-argument | One strong answer, two claims conceded |
