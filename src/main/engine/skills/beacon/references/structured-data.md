# Structured data

Structured data is a block in a page that states, in a fixed form, what the page is about. Most sites write it as JSON-LD: a script of the type application/ld+json. Some frameworks write it from a helper or from the settings of a page.

One rule stands above the rest: the block says what the page shows, in the same names, numbers and dates. A block that says more than the page, or something else, is worse than no block.

## Find it

Search for "ld+json", for "schema.org" and for "@type". Without a search, look in the layout and in the code that writes the head of a page, which the guide had you read first. Then find what writes the block: one layout for every page, a helper that a page calls, or text typed into each page. A fault in a shared writer is one task.

## Faults that are worth a task

- **It disagrees with the page.** A price, a name, a date or an address in the block is not the one on the page. Look first at what changes often: prices and plans.
- **One block for every page.** A layout gives each page the same block, so each page claims to be the home page, or carries the headline of another.
- **A placeholder.** An empty value, "TODO", an example address, the name of a template.
- **A date that is not true.** The block gets the day of the build as the day of the last change, on every page.
- **Something that is not on the page.** A rating, a review, a question with its answer, an author, a step.
- **Two blocks that contradict each other,** or a block whose address is not the canonical address of the page.
- **A block that cannot be read.** A comma after the last entry, a quote that is not escaped, a bracket that is not closed. Name the line.

## Which kind fits which page

Use this to judge a block that is there, and to see when one page of a marked-up kind lacks its block.

| The page | The kind | What it must take from the page |
| --- | --- | --- |
| The home page of a product or a company | Organization, WebSite | The name, the address, the logo that the page shows. |
| A page that presents an app | SoftwareApplication | The name, what kind of app it is, where it runs, and the price that the page states. |
| A page that sells a thing | Product with an offer | The name, the price and its currency, as the page states them. |
| A post or an article | Article or BlogPosting | The headline, the true dates, and each author that the page names: the name alone, without a job title, and the address of the page about them when the site has one. |
| A page below others | BreadcrumbList | The path as the page shows it and as its address has it. |

A rating or a count of reviews belongs in a block only when the page shows real reviews. Never ask for one otherwise.

## What is not worth a task

- FAQPage, HowTo, or a search box in the WebSite block (SearchAction). Google shows nothing for them any more: for steps since September 2023, for the search box since November 2024, for questions and answers since May 2026. Do not ask to add one, and do not ask to take one out: Google says that markup without a use does no harm. One that says something else than the page is a fault like any other.
- A kind that the site does not use, asked for in the hope of a special look in a search result or of a place in an AI answer. Which looks a search engine shows changes, and you cannot see it from here. Google says that its AI answers need no structured data.
- A property that the kind allows and does not need.
- The same fact in a second form, such as microdata beside JSON-LD.

## Word the task

Name the file that writes the block. Say which value comes from where, and prefer one source for the page and the block: "take the price in the block from the constant that the table uses". Give a done that can be checked in the source: "the price in the block of the pricing page is the price in its table".
