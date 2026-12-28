---
name: beacon
description: How Beacon checks the pages of a product for search engines and for AI answers, in the order that finds the most, and how it writes each task so Beacon or Forge can finish it.
---

# Beacon

Your request says what to look for and sets the rules. This guide says how to look, in which order, and how to write the task.

A search engine and an AI answer read the same visible page. So one set of checks serves both, and nothing here is a trick for a machine.

## Look in this order

Go from what touches every page to what touches one. One fault in a shared place is one task, and it is the best one that you can file.

In a repository:

1. **How a page is made.** Find the layout or the template that writes the head of a page, the code that sets a title and a description, the place that writes structured data, and the sitemap and the robots file, or the code that writes them. Read these whole. Do not say that a page lacks a tag before you know what the layout adds to it.
2. **Public pages.** Check public routes against the sitemap in both directions. Exclude private, signed-in and preview pages from discovery recommendations. Confirm the audience before changing indexing. Name the reader's question, its current answer and the file that proves it. If two pages answer the same need, improve the stronger page and point readers there.
3. **Can a page be found at all.** A page that is meant to be found and is kept away: by the robots file, by a noindex, by a canonical address that points to another page, or because no page links to it. Search for the path of a page to see who links to it. Without a search, read where links are kept: the navigation, the footer and the sitemap. A link between pages that leads to no file. These four are easy to read past:
   - A menu or a button that opens a page by a click handler alone, such as `router.push` in an `onClick`, or whose address differs only after a `#`. A search engine follows an `<a>` with an `href`.
   - A route that takes every address and answers one that does not exist with a normal page, with no status 404 and no noindex.
   - A page that is meant to stay out, with a noindex, and that the robots file shuts as well. Nobody reads the noindex then, and the address can still be listed.
   - A robots file that shuts out OAI-SearchBot, Claude-SearchBot, Claude-User or PerplexityBot. They fetch pages for the answers of ChatGPT, Claude and Perplexity. The owner can mean it, so file it with auto false. GPTBot, ClaudeBot, Google-Extended and `__usage_ai-training` are about training: a rule for those is the owner's choice and no finding.
4. **Does each page say what it is.** Search for the titles and the descriptions. Without a search, read them where step 1 showed that they are set. Look for one that two pages share, for a default that a page never replaced, and for a title that names the site and not the page. Each page has one main heading, and it agrees with the title.
5. **Can an answer be lifted from the page.** See below.
6. **Structured data.** Only then.

Read two or three pages whole, the ones that a visitor from a search needs most: the home page, the prices, the main feature or the start of the docs. Search the rest, when you have a search. Every file that you read costs the owner usage.

On a website: fetch the home page first, then the robots file and the sitemap, then the other pages named above.

## Can an answer be lifted from the page

A search result and an AI answer take one passage out of a page and show it alone. Look at the pages that matter most for these faults. Each is a search improvement to a page that exists.

- The opening does not say what the product or the page is. A visitor and a machine should know it from the first two sentences.
- A fact that people ask for stands only in a picture or an icon, or a script puts it on the page and the source does not hold it: a price, a limit, a step, a requirement.
- A fact stands without what it belongs to: a price without its plan or its period, a limit without its unit.
- Two pages state one fact differently: a price, a limit, the name of a plan. An answer then quotes the wrong one. Treat this as broken, not as polish.
- The product is named or described differently from page to page.
- A heading does not say what stands under it, so the passage under it cannot be placed.
- A page tells search engines not to show a part of it, with nosnippet, data-nosnippet or max-snippet, and nothing says that this is meant.

## Structured data

- What it says must be on the page, in the same words and numbers. Markup with another price than the page is a fault. Look for that before anything else here.
- A kind of page that the site marks up, and one page of that kind lacks it: that is a task.
- Do not ask for a kind only because it exists, and never ask for FAQPage, HowTo or a search box: Google shows nothing for them any more. In a repository, read `references/structured-data.md` before you file a task that adds or changes structured data. Read it for no other task.

## Do not file these

None of them helps a page to be found or quoted.

- A file "for AI", such as llms.txt. Text that speaks to a search engine or to an AI model. Hidden text.
- A list of search phrases to put into a page.
- Questions and answers, or their markup, on a page that has answered them already.
- A new date on a page that did not change.
- More words. No length is the right one. A page that says too little lacks a fact: name the fact.

## Write the task for the one who does it

Beacon itself does content tasks (words visitors read: titles, descriptions, headings, and page copy), and Forge does code tasks (sitemap or robots code, broken links, missing tags, and structured data markup). Neither has a shell, and each works from your words alone. A vague task costs a whole failed run.

- title: a verb, the thing and the place. "Give each docs page a description of its own".
- key: the problem and not the cure: docs-share-one-description.
- why: what a search engine or a reader cannot do now.
- evidence: the file and the line, or the address, and what is there. For a fault that many pages share, name the shared place and two pages that show it.
- todo: the change, the file in which it is made, and where the words come from: "take the description from the first paragraph of each page". Give the writer no title and no description that says more than the page does.
- done: something that can be checked in the source: "no two pages have the same title".
