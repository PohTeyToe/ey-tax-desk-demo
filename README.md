# Tax Desk

A desk that answers from EY Canada's public guide *Managing your personal taxes 2026-27: A Canadian perspective*, checks the guide's Budget 2026 pages, or declines.

Live: https://ey-tax-desk-demo.vercel.app

## The idea

Budget 2026 was tabled on November 5, 2026, very close to the guide's deadline. EY tells readers so: the "Important note for users" on page 2, repeated on page 8, says the budget measures are not in the chapters and sit in a feature chapter instead (pages 8 to 12), with references to the chapters they affect.

A person who reads the guide in order sees that note. A search for a topic does not land on it. So a desk that searches the guide needs its own step to check the budget pages. Example: the instalment threshold is $3,000 on page 202 (Chapter 17), and page 12 says Budget 2026 proposes $7,500 from 2028. Both are right, for different tax years.

Pasting the top search results is not enough either. With 3 passages, all 5 budget-related example questions get the right budget page, but only 3 get the passage that states the change. The other 2 get that page's paragraph on today's rule. The budget check adds the change for all 5.

`pipeline/extract.py` looked through every chapter page (13 to 209) for a Budget 2026 measure by name and found none, as EY's note says. Page 26 links to EY's web page for 2026 budget information. Pages 210 to 228 are appendices, tables and back matter.

## The error check: stop

`pipeline/check.json` holds 24 questions, the clause that would be right for each, and the rule for the call. It was committed before the search was changed or run on it (see the git history).

| Result | Count |
| --- | --- |
| Cited the right page and sentence | 11 of 18 |
| Rightly declined | 5 of 6 |
| Declined by mistake | 2 |
| Wrong | 6 of 24 |

The rule says stop above 1 in 5 wrong, so the call is **stop**: this word search should not answer clients. Three of the six wrong answers are on the right page but quote the wrong sentence. The search changed once after the first run, to fix "Do I have to pay installments?", which is not in the set. The result was the same before and after.

The check is small and was written by the same author as the search. It passes a sentence that holds the expected words, which is generous once: the wheelchair question passes on a line about altering a vehicle.

## What is real and what is written for the page

- **Real:** search (BM25 word ranking), the budget check (12 items matched by their own words), cite or decline, and the error check all run in the browser. No AI model and no server. The tour, the example questions and the visitor's own question use the same function, `decide()`.
- **Real:** every quote is EY's text, word for word. `pipeline/resolve.py` fails the build if any of the 42 fixed quotes is not in the guide.
- **Written for this page:** the six example questions, their short per-year answers and the check questions. They were not checked by a tax professional. A short answer shows only when the search cites the clause it was written from.
- **Limits:** the desk reads 24 of the guide's 228 pages and not EY Tax Alert 2026 No. 48. Word search misses synonyms. It declines its own caregiver example, although page 126 answers it. Budget items are proposals, not law. Footnotes are left out.

## What this repo includes from the guide

- `public/data/corpus.json`: the text of the 24 pages the desk searches, without footnotes.
- `public/clips/`: 42 small cut-outs, one per quoted passage. No full page images. Earlier commits had 24 page images.
- Not included: the PDF and the other 204 pages. Get the guide from EY: https://www.ey.com/content/dam/ey-unified-site/ey-com/en-ca/insights/tax/managing-your-personal-taxes/documents/ey-managing-your-personal-taxes-2026-27-canada.pdf

The guide is EY's work. Not tax advice. Not affiliated with or endorsed by EY.

## Run it

```
npm install
npm test
npm run dev
```

To rebuild the data from the PDF (needs PyMuPDF and Pillow):

```
python pipeline/extract.py path/to/guide.pdf   # passages and sentences
python pipeline/resolve.py                     # pins every quote, or fails
python pipeline/clips.py path/to/guide.pdf     # cut-outs of the quoted passages
```

- `pipeline/desk.json`: the 12 budget items (quotes, start year, the clause each changes) and the example questions.
- `src/engine.ts`: search, cite or decline, budget check, tax-year rule and error check.
- `src/main.ts`: the page.
- `tests/faults.test.ts`: one test per fault found in review, run against the real page in jsdom.
