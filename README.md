# Tax Desk

Two systems answer the same 24 tax questions from EY Canada's public guide *Managing your personal taxes 2026-27: A Canadian perspective*. Each has to quote the guide or decline. Code then checks whether Budget 2026 proposes to change the rule that was quoted.

Live: https://ey-tax-desk-demo.vercel.app

Built by Abdallah Safi ([PohTeyToe](https://github.com/PohTeyToe), [LinkedIn](https://www.linkedin.com/in/abdallah-safi)) as a work sample for EY Canada's Forward Deployed Engineer role, Rapid Innovation Lab. Unofficial. Not affiliated with or endorsed by EY.

## The result

| 24 questions | Cited right | Rightly declined | Declined by mistake | Wrong | Call |
| --- | --- | --- | --- | --- | --- |
| Word search (baseline), corrected | 10 of 18 | 5 of 6 | 2 | 7 | **Stop** |
| Word search (baseline), as first published | 11 of 18 | 5 of 6 | 2 | 6 | **Stop** |
| Claude Opus 5.6, run 1 | 16 of 18 | 6 of 6 | 2 | 0 | **Scale** |
| Claude Opus 5.6, run 2 | 16 of 18 | 6 of 6 | 2 | 0 | **Scale** |
| Claude Opus 5.6, run 3 | 16 of 18 | 6 of 6 | 2 | 0 | **Scale** |

The rule: scale if no answer is wrong and at least 80% of the answerable questions are cited right. Stop if more than 1 in 5 answers are wrong. Iterate in between. The rule was set before Claude's first run.

**One expected answer was corrected on December 26, 2026, after the results were known.** The word search was first published at 11 of 18 cited right and 6 wrong. For "Can I claim a wheelchair as a medical expense?" the expected words were "heelchair", so a line about altering a vehicle passed. The guide's own entry is the one-word bullet "Wheelchair" on page 133, and that is now the expected answer. The word search is at 10 of 18 and 7 wrong, still Stop. Claude's counts are the same with either answer.

**Scale here means one step:** a pilot with tax staff on their own questions, with a person checking every quote. Not clients yet.

Claude's two mistaken declines:

- **Holding shares for 24 months.** The word search did not put the right passage among the 8 it handed over for this question. Better search is the next thing to fix.
- **Wheelchair.** The guide lists "Wheelchair" as a one-word bullet, and the search skips lines that short. Claude never saw it. The word search cites a line about altering a vehicle, which is wrong.

What this does not show: one person wrote the questions, the expected clauses and both systems. 24 questions are few. Three runs that agree show that Claude is steady, not that the questions are good ones.

## How the Claude runs were made

- `pipeline/claude-run.ts` calls the signed-in Claude Code CLI (`claude -p`), model `claude-opus-5-6`, high effort, on December 24, 2026. No API key.
- The word search picks up to 8 passages for each question. Two questions got fewer, because fewer matched: 1 for the CPP question and 3 for the vet bills. Claude gets the question, those passages and `pipeline/prompt.md`. It never gets the expected clause. Each question is a separate call with no tools. The CLI adds a short note of its own, such as the date and system type.
- `public/data/claude.json` holds every reply as it came, with the model, prompt, date, start times and passages shown.
- Code checks each quote. It must be in a passage Claude was shown, word for word. Only curly quotes and spacing are evened out. A quote that fails counts as wrong. None failed.
- A right answer means the same for both systems: the cited sentence is on the expected page and holds the expected words.
- The site only reads the saved file. It never calls a model.

`pipeline/check.json` holds the questions, expected clauses and rule. Since it was added, one thing in it has changed: the expected answer for the wheelchair question, on December 26, 2026, after the results were known. The old answer is kept next to the new one. The history shows the file was first committed before the first published result, but only minutes before, so it does not prove the order of the work. The Claude prompt and scoring were committed seconds before the runs started.

## The Budget 2026 check

Budget 2026 was tabled on November 5, 2026, close to the guide's deadline. EY's note on page 2, repeated on page 8, says the budget measures are not in the chapters and sit in a feature chapter (pages 8 to 12). So the instalment threshold is $3,000 on page 202, and page 12 says the budget proposes $7,500 from 2028. Both are right, for different tax years.

`pipeline/desk.json` lists 12 budget items, each with its proposal, its start year and the clause it changes. When a quoted passage uses an item's words, the desk adds the proposal.

`pipeline/extract.py` searched the chapters (pages 13 to 209) for phrases such as "2026 federal budget" and "Budget 2026" and found none. That is a search for the phrase, not for each measure. One measure is in the chapters by name: the Productivity Mega Deduction, on pages 42, 43 and 56, as draft legislation from September 2026.

## The "Try the word search I stopped" box

This is the word search, not Claude. It looks at one sentence, the closest it finds. It shows that sentence only when it holds every key word typed, and stamps it "Words match, unchecked". Otherwise it declines, even if another sentence holds them all.

`tests/typed.json` has 48 questions written after that rule was fixed and before they were run. Measured once, with no change to the rule since:

| 48 typed questions | Count |
| --- | --- |
| Sentence shown, right | 8 |
| Sentence shown, wrong | 3 |
| Rightly declined | 13 |
| Declined, but the pages answer it | 24 |

So 3 of 48 were wrong, or 3 of the 11 sentences shown. That is about 1 in 4, the rate the page states. The same search with the older, looser bar gets 21 of 48 wrong. The price is that it declines most fair questions.

## What is real and what is written by hand

- **Real:** every quote is EY's text. `pipeline/resolve.py` fails if any of the 43 fixed quotes is not in the guide.
- **Written by hand:** the questions, the expected clauses and the short answers per tax year. No tax professional checked them. A short answer shows only when Claude quoted a clause it was written from.
- **Limits:** the desk reads 24 of the guide's 228 pages and not EY Tax Alert 2026 No. 48. Budget items are proposals, not law. Footnotes are left out.
- **Built with** Claude Code.

## What this repo includes from the guide

- `public/data/corpus.json`: the text of the 24 pages the desk reads, without footnotes.
- `public/clips/`: 43 small cut-outs, one per quoted passage. No full page images. Earlier commits had 24 page images.
- Not included: the PDF and the other 204 pages. Get the guide from EY: https://www.ey.com/content/dam/ey-unified-site/ey-com/en-ca/insights/tax/managing-your-personal-taxes/documents/ey-managing-your-personal-taxes-2026-27-canada.pdf

The guide is EY's work. Not tax advice.

## Run it

```
npm install
npm test
npm run dev
```

Browser test (Chromium, Firefox and WebKit at 1440 and 390 px):

```
npx playwright install
npm run build && npx vite preview --port 4173 &
npm run test:browser
```

To rebuild the data from the PDF (needs PyMuPDF and Pillow), or run Claude again:

```
python pipeline/extract.py path/to/guide.pdf   # passages and sentences
python pipeline/resolve.py                     # pins every quote, or fails
python pipeline/clips.py path/to/guide.pdf     # cut-outs of the quoted passages
node pipeline/claude-run.ts 3                  # needs a signed-in Claude Code CLI
```

- `pipeline/numbers.ts`: fills the scores and the example buttons into `index.html` when it is built, from the saved results.
- `src/engine.ts`: word search, quote check, budget check, scoring.
- `src/main.ts`: the page.
