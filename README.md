# Tax Desk

Two systems answer the same 24 tax questions from EY Canada's public guide *Managing your personal taxes 2026-27: A Canadian perspective*. Each has to quote the guide or decline. A visitor can also type a question and get one of 145 replies Claude gave earlier, with the page it quoted and what Budget 2026 proposes to change. Nothing on the page is live and there is no key in it.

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

## The question box

The box searches 145 saved questions: the 24 check questions (run 1), the 6 examples (run 1) and 115 more. Typing lists the closest ones, word for word. If the typed words match one closely enough, Enter opens it under its exact wording, so nobody thinks Claude read theirs. If they are only close, the desk asks "Which of these did you mean?" and lays out up to four saved questions as cards. If nothing is close, it says Claude has not been asked that and shows the topics it covers.

**The 115 extra questions are a separate set. They never count toward the result above.** They are written as a client or a tax professional might ask them, some in the knowledge that these pages have no answer, and were committed before they were run ([`pipeline/more.json`](pipeline/more.json)). The commit is only two seconds before the run started, so the history does not prove the order of the work. They ran once, on December 26, 2026, in 115 calls, with the same model, effort, prompt and search. Every reply is in `public/data/more.json` as it came. Each one was then read against the guide's text:

| 115 extra questions, run once | Count |
| --- | --- |
| Quoted, and the quote answers | 80 |
| Quoted, but the quote does not answer. Not offered | 3 |
| Quote rejected by the code | 0 |
| Rightly declined | 19 |
| Declined, but these pages answer it | 13 |

- **The 3 not offered** quote real lines. Two are menu entries such as "Changing your address or telephone numbers", for "How do I change my address with the CRA?". One speaks of "the third alternative" without saying what it is. The desk says so instead of showing them.
- **The 13 misses** have one cause: the word search did not put the right passage among the 8 it handed over. The desk shows that passage and says it was found later, not by Claude's search.
- `pipeline/review.json` holds this reading, question by question. Claude Code wrote the questions and did the reading, so a Claude model reviewed a Claude model. No tax professional has checked it.

**Budget notes and tax years.** For the 24 and the 115, the budget note was picked one by one in the same review, and only where the budget would change the rule in the quote. The year buttons show only then. If the quote is itself a proposal, the desk says so. If the guide gives an amount for 2026, the desk says that for later years. Only the 6 examples have short answers, written by hand.

**Does the matching mix questions up?** `tests/phrasings.json` has 150 phrasings, each with the saved question it should open or none. They include questions the guide cannot answer and lookalikes that need a different answer, such as "How much is the provincial caregiver credit in Alberta?". The first two sets were written before any matching rule existed. The rule was set on set 1. Sets 2 and 3 were each committed first and then run once.

| Phrasings | Asked | Right question | Listed to pick from | Rightly no answer | Wrong question |
| --- | --- | --- | --- | --- | --- |
| Set 1, first try | 50 | 19 | 9 | 22 | 0 |
| Set 2, run once | 54 | 22 | 10 | 21 | 1 |
| Set 3, run once | 46 | 9 | 8 | 28 | 1 |
| Rule as it stands, all three sets | 150 | 57 | 20 | 73 | 0 |

"Can I claim travel to work in another city?" opened the one about seeing a doctor in another city, and "What is the Productivity Mega Deduction limit?" opened "What is the Productivity Mega Deduction?". Both causes are fixed. Trying the page by hand then led to a slightly stricter match. The last row was measured after all of that, so it is not a fresh test. On fresh phrasings 2 of the 33 questions opened were the wrong one. The exact wording on the desk is there for those cases.

**Does a visitor get to the answer?** Opening an answer needs a close match, and the words that narrow a question ("federal", "to spend", a province, a tax year) must fit the saved one. If the visitor names 2026, 2027 or 2028, the answer opens on that year. If the saved answer does not cover the year typed, nothing opens and the cards say so. The cards may be looser: they also look at the guide's passage behind each reply and at a list of everyday words ("wifi" for internet). One shared common word is not enough for a card.

`tests/visitor.json` has three sets of 40 phrasings as people type. Each set was committed before it was run, and run once. In each, a saved reply covers 30 and none covers 10. "Reached" means the right question opened on Enter, on the right year, or was on a card, one tap away.

| Visitor phrasings | Reached, of 30 | Only wrong cards | Nothing | Not covered: told so, of 10 | Not covered: got cards |
| --- | --- | --- | --- | --- | --- |
| Set A, first try | 10 | 5 | 15 | 7 | 3 |
| Set B, first try | 20 | 6 | 4 | 6 | 4 |
| **Set C, first try** | **27** | **0** | **3** | **4** | **6** |
| Set A, rule as it stands | 25 | 4 | 1 | 7 | 3 |
| Set B, rule as it stands | 19 | 6 | 5 | 9 | 1 |
| Set C, rule as it stands | 29 | 0 | 1 | 4 | 6 |

Set C is the latest fresh test, run after every change above. 14 of its 40 name a tax year, a province or a state. Its wording is plainer than set B's, so the jump from 20 to 27 is not all due to the rule. It showed that "tax deadline 2026" found nothing. That was fixed afterwards, so the last three rows are not fresh tests. No phrasing in any set opened a wrong answer.

## How the Claude runs were made

- `pipeline/claude-run.ts` calls the signed-in Claude Code CLI (`claude -p`), model `claude-opus-5-6`, high effort. The check and the examples ran three times on December 24, 2026, the 115 extra questions once on December 26. No API key.
- The word search picks up to 8 passages for each question. Two of the 24 got fewer, because fewer matched: 1 for the CPP question and 3 for the vet bills. Claude gets the question, those passages and `pipeline/prompt.md`. It never gets the expected clause. Each question is a separate call with no tools. The CLI adds a short note of its own, such as the date and system type.
- `public/data/claude.json` (and `more.json` for the extra questions) holds every reply as it came, with the model, prompt, date, start times and passages shown.
- Code checks each quote. It must be in a passage Claude was shown, word for word. Only curly quotes and spacing are evened out. A quote that fails counts as wrong. None failed.
- A right answer means the same for both systems: the cited sentence is on the expected page and holds the expected words.
- The site only reads the saved files. It never calls a model.

`pipeline/check.json` holds the questions, expected clauses and rule. Since it was added, one thing in it has changed: the expected answer for the wheelchair question, on December 26, 2026, after the results were known. The old answer is kept next to the new one. The history shows the file was first committed before the first published result, but only minutes before, so it does not prove the order of the work. The Claude prompt and scoring were committed seconds before the runs started.

## The Budget 2026 check

Budget 2026 was tabled on November 5, 2026, close to the guide's deadline. EY's note on page 2, repeated on page 8, says the budget measures are not in the chapters and sit in a feature chapter (pages 8 to 12). So the instalment threshold is $3,000 on page 202, and page 12 says the budget proposes $7,500 from 2028. Both are right, for different tax years.

`pipeline/desk.json` lists 12 budget items, each with its proposal, its start year and the clause it changes. For the 6 examples, code adds the proposal when the quoted passage uses an item's words. For the other questions it was picked in the review.

`pipeline/extract.py` searched the chapters (pages 13 to 209) for phrases such as "2026 federal budget" and "Budget 2026" and found none. That is a search for the phrase, not for each measure. One measure is in the chapters by name: the Productivity Mega Deduction, on pages 42, 43 and 56, as draft legislation from September 2026.

## The word search box, removed

Until December 26, 2026 the page had a second box that ran the stopped word search on anything typed. It declined most fair questions, so it is gone. Its rule: look at the closest sentence and show it only when it holds every key word typed.

`tests/typed.json` has 48 questions written after that rule was fixed and before they were run. Measured once, and still checked by the tests:

| 48 typed questions | Count |
| --- | --- |
| Sentence shown, right | 8 |
| Sentence shown, wrong | 3 |
| Rightly declined | 13 |
| Declined, but the pages answer it | 24 |

So 3 of 48 were wrong, or 3 of the 11 sentences shown. The same search with the older, looser bar gets 21 of 48 wrong. The price is that it declines most fair questions.

## What is real and what is written by hand

- **Real:** every quote is EY's text. `pipeline/resolve.py` fails if any of the 43 fixed quotes, or any passage named in the review, is not in the guide.
- **Written by hand:** the questions, the expected clauses and the short answers for the 6 examples. No tax professional checked them. A short answer shows only when Claude quoted a clause it was written from.
- **Limits:** the desk reads 24 of the guide's 228 pages and not EY Tax Alert 2026 No. 48. Budget items are proposals, not law. Footnotes are left out.
- **Built with** Claude Code.

## What this repo includes from the guide

- `public/data/corpus.json`: the text of the 24 pages the desk reads, without footnotes.
- `public/clips/`: 122 small cut-outs, one per passage the page quotes, from the same 24 pages. No full page images. Earlier commits had 24 page images.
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
node pipeline/claude-run.ts more               # the extra questions, only those with no saved reply yet
```

- `pipeline/numbers.ts`: fills the scores and the example buttons into `index.html` when it is built, from the saved results.
- `src/engine.ts`: word search, quote check, budget check, scoring.
- `src/match.ts`: which saved question the typed words mean. `src/topics.ts`: what the desk offers when nothing is close.
- `src/main.ts`: the page.
