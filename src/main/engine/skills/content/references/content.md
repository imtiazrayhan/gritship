# Writing what visitors read

Use this for a page, a post, a docs page, or the title and description of a page.

The goal is one text that does three things. A reader gets an answer that they can act on. A search engine can tell what the page is for. An AI answer can quote the page without getting it wrong. The same visible words do all three: there is no second version for machines.

You have the repository and the task, and nothing else. You cannot open a web page or look up what people search for. That decides what you may say.

The request can name files in which the owner keeps rules for the content of this site. Read those first. Where they and this guide differ on the form, the length or the parts of a page, the rules of the owner win, also over the pages that are there. Part 2, "What you may say", holds in every case.

A task can hold what was looked up for you: the phrases that people type, the kind of page that a search shows for them, and the questions that such a person has. Take the subject, the words of the title and the questions from there. They say what people want to know. They are not facts about the product or the world. Answer each question from the repository, and leave out the one that it cannot answer: name it in `verify`. Repeat nothing that the task says of another site or product.

## 1. Before you write

1. **Say the job in one sentence.** "For [a reader in this situation] who wants to [do this], the page gives [this answer, example or tool], and it is true because [these files, or these words of the task]." If you cannot fill it in, the page has no reason yet. See "When to stop".
2. **Look for a page that already does this job.** Search the site for the subject. If one exists and the task does not ask for a second page, improve that one. Two pages for one job compete with each other.
3. **Learn how this site makes a page.** Read two pages of the same kind, and the layout or template that they use. Note where the file goes, which fields its head or front matter has, how a title is built, and how a page gets into the menu, the lists and the sitemap. Follow that pattern exactly. A field that is missing or misspelled can break a build that you cannot run.
4. **Collect the facts.** Find the files that hold what the page will state: prices, limits, names of settings, steps, versions. Read those. Do not read the whole site.

## 2. What you may say

Every statement that a reader could act on needs a ground that you can point to.

| Kind of statement | Its ground | How to write it |
| --- | --- | --- |
| About the product | A file in the repository: code, a setting, an existing page, the README, the changelog. Or the words of the owner in the task. | State it plainly, with its plan, version or limit beside it. Take names, numbers and labels from the file, letter for letter. |
| About the world: a statistic, a study, what another product does or costs | Only the task, a file in the repository or the block named "sources" of your request, that gives it with its source. | Name the source as you got it. Without one, leave the statement out, and write the passage so that it does not need it. |
| A worked example | Your own sum, on assumptions that you state. | Open with "Say" or "Suppose". The reader can check the sum. An example explains. It does not prove how often something happens. |
| A recommendation | A reason, and the case in which it turns around. | "Start with the free plan when one person plans. With three people, its limit of two lists is reached in the first week." |

A file is no ground when its code is switched off or nothing reaches it, when it is a plan, such as a TODO or a roadmap, or when it is made up, such as test data, a seed or a mock-up with customers in it. And a ground carries what limits it: "up to", "from", "about", "in beta", "on the Pro plan". Without that word the page promises more than the product gives.

Never make up any of these. Use one only when the task or the repository holds it.

- A statistic, a percentage, a study or a survey.
- A quote, a testimonial, a review, a rating, a customer, a logo.
- A story of use or of a test: "we tested", "in our experience", "our customers tell us", "after three months".
- An award, a rank, "the best", "the leading", "trusted by".
- What a named competitor lacks, costs or does badly.
- An author, a job title or a biography.
- A picture or a screenshot that is not a file in the repository.
- How many people search for something, or what else they ask.

When the task asks for a comparison and gives no facts about the other product, compare with the way of working instead: a spreadsheet, a paper list, doing it by hand. Say on the page what the comparison covers. Say of that other way only what a reader can check by doing it.

## 3. Shape the answer

Pick the shape from what the reader asks.

| The reader asks | Lead with | Then show |
| --- | --- | --- |
| What is this? | A plain definition, and the distinction that prevents a mistake. | An example and a counterexample. |
| How do I do this, or fix it? | What is needed, and the first safe step. | The steps in order, the result to expect, one likely failure and the way out of it. |
| Which should I choose? | The condition under which each option wins. | The same criteria for each, the full cost, the limits, and who should not choose the product. |
| What changed? | The difference, since when, and for whom. | How it was before, and what to do now. |

Then write it so that it holds when it is found and when it is quoted.

- **Title, main heading and opening say the same thing.** Use the words of the task for what people search, once, where they fit. Promise only what the page gives.
- **Answer in the first two sentences.** Give the answer or the first step, say whom it is for, and put the condition that decides beside it. Then give what a short answer cannot hold: the example, the table, the steps. Background comes last or not at all.
- **One job for each section.** A heading says what stands under it. Use a question as a heading only when the first sentence under it answers that question. Lead with the result, then the ground for it, the exception and the next step.
- **Keep each fact whole.** A search result and an AI answer lift one passage out of the page. So a passage names its subject and carries its unit, plan, version and condition. Write "The Plus plan keeps every past week", not "It keeps them all". Read your most important passage alone, with its heading. Could a reader repeat a wrong price, limit or audience from it? Then put the missing words back. Give a price or a limit in full at the place where the reader decides on it. Elsewhere the name of the plan is enough: a number that returns in every section makes the page hard to read.
- **Name things one way.** Say once, near the top, what the product is and whom it is for, in plain words. Use one name for the product, for a plan and for a setting everywhere, and it is the name that the product itself shows.
- **Use the right form.** A sentence for a fact. A table for things that are compared by the same attributes. A numbered list for steps. Keep every fact that matters in text, never in a picture alone. Describe each picture in its alt text, and give it its width and height.
- **Write like the person who does the work.** Concrete nouns, active verbs, the reader as "you". A limit with its number beats an adjective. Cut the opening that says nothing, hype, urgency, and the ending that repeats the page. Put the reader in a scene where it helps: "Say you plan on Sunday for four people."
- **Cut what only sounds written.** The denial of something that nobody said ("not just a list, but a system"). A last line that sums up or praises what stands above it. A third item that is there to make three. A bold label that its own sentence repeats. "Serves as" for "is". One of these alone can be right: change it only where the plain form says the same.
- **Make a call.** Say what to do and why, and the case in which another choice is right. A page that never decides is of no use.
- **End at the next useful step.** A link to the tool, the setting or the next page. The reader must be able to use the answer without buying anything.
- **Length follows the job.** There is no number of words to reach, and no best length. Add a list of questions and answers only for real questions that the page has not answered already.

Do not do these. None helps, and search engines hold some of them against a site.

- Repeat a search phrase, or make a page for each wording of one question.
- Speak to a search engine or to an AI model in the text, hide text, or add a file "for AI", such as llms.txt, that the task does not ask for.
- Give a page a new date without a real change.
- Copy the outline of another page of the site and change the names. The test: put the nearest other subject in the place of yours. If the reasons, the examples and the verdict still fit, the page says nothing of its own.

### Words that are there already

The task names what is wrong. Change that, and leave the rest of the page as it is, also where you would have put it another way.

- A quote stays letter for letter. So do names, dates and numbers that the task does not touch.
- The address of the page, the ids of its headings and its links stay. Others link to them.
- A page that you read to learn its form gives you its form, and none of its facts, examples or quotes.

## 4. Fit the page into the site

A page that the site does not lead to is not found.

- **Address.** Short lower-case words with hyphens that say what the page is. No date, and no number that will age.
- **Title and description.** Each page has its own. A title of at most 60 letters that says what the page is, built like the other titles of the site, with the words that tell it apart first: a search cuts a long title. Leave the name of the site out when the layout adds it. A description of 60 to 160 letters that says what the reader gets. Both agree with the main heading. Fill the canonical address and the fields for sharing the way the other pages do.
- **One main heading,** and the headings under it in order.
- **Links in.** Add a link to the page from at least one existing page where a reader would want it, in a sentence, with words that say where it leads. Add it to the menu, the footer or the list of pages when pages of its kind are there.
- **Links out.** Link to what the reader needs before and next. Link only to a file that you saw in the repository. Never guess an address, and leave no `#`, "TBD" or example address in a link or a button: leave the link out and name it in `verify`. Link to another site only when the task, the repository or the block named "sources" of your request gives the address.
- **Sitemap and robots.** When the sitemap is a file that is kept by hand, add the page. When it is built, check what puts a page into it. Do not keep search engines from the page, or from showing a part of it, unless the task says so.
- **Structured data.** When pages of this kind carry it, give the new page the same kind, filled only with what the page shows. Add no kind that the site does not use, unless the task asks. Mark up nothing that is not on the page.
- **One fact, one value.** When you state or change a price, a limit or a name, search the site for the other places that state it, and make them agree.
- **Dates.** A date on a page must be true. When a page needs the date of today and you do not know it, take the date from the task. When the task gives none, tell the owner in `verify` to set it.

## 5. What each kind of page must have

- **How-to, tutorial, fixing a problem.** What is needed first. The exact steps, with the labels as the product shows them: read them in the code. A worked example with its result. One likely failure, and what to do then.
- **Comparison, alternative, "best" list.** Say that the makers of the product wrote the page. Whom it is for. The same criteria for every option. What the reader gives up with each. Who should not choose the product. No winner by adjectives.
- **Landing, feature or use-case page.** What it is, for whom, what the reader can do with it, one concrete example, the limits that apply, such as the plan or the version, and the next step.
- **Docs or reference.** The real task, what it needs, the version or plan, the limits, and one example that can be checked, or the exact meaning of each field. Defaults and limits come from the code.
- **Release note, "what changed".** What changed, how it was before, since which version, whom it affects, and what to do.
- **Glossary or hub.** Settle what the word means here, give a short rule for choosing, then lead to the pages that go deeper. A list of links alone is not a page.

## 6. Before you answer

1. Read the page as the reader. Is the question answered in the opening?
2. Check every number, name, price and limit against the file that you took it from.
3. Check every link against a file that exists.
4. Check that nothing from the list in part 2 slipped in.
5. Keep this guide off the page: no note about method, no word about AI or search engines.

In your answer:

- `summary`: which page you wrote or changed, the job that it does and for which reader, and which pages now link to it.
- `verify`: what the owner should open and look at. Then every statement that you took from the task and could not confirm in the repository, and what you left out because it had no source.

## When to stop

Put back what you changed and say why in `blocked` when:

- the page cannot be useful without facts that neither the task nor the repository gives. Ask for them in at most three questions that the owner can answer in a line each;
- the task asks for proof that does not exist: results, reviews, a test that nobody ran;
- the task asks for many pages that differ only in a name, a place or a search phrase.
