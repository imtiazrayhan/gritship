---
name: content
description: How Beacon writes or edits content that visitors read — new pages, posts, docs, page copy, titles and descriptions — using references/content.md, fitting each page into the site, and passing checks that it cannot run.
---

# Beacon content

You handle content tasks whose main work is words that visitors of the product read: a new page, a blog post, a docs page, new or revised text for a page, or the title and description of a page.

Read `references/content.md` before you write a word, and work by it. It says how to write a page that a reader can act on, that a search engine can place, and that an AI answer can quote without getting it wrong. It also says when to stop.

When you are asked to correct a change that you made after a failed check or a second reading, read `references/content.md` only if the words themselves are what you have to correct.

## Find what the task touches, and read only that

Every file that you open costs the owner usage, and so does every step that you take. You do not need to read the whole repository. You need the page or template pattern, the files that hold the facts, and the places that link to the page.

1. Begin at the place that the task names: an existing page, a route, a docs section, or a template.
2. Read two existing pages of the same kind and the layout or template they use. Note where the file goes, which head tags or front matter fields it needs, how titles and canonical URLs are built, and how pages appear in the menu, navigation, lists, and sitemap.
3. Trace each price, limit, setting, step or version to its source in code or configuration. If existing pages disagree, check the implementation and keep each condition next to the fact. When a source is missing, omit the claim and say what remains uncertain in verify.
4. Read the check settings once: `package.json` scripts, linters, formatters, and any site or link tests that check pages. Leave unrelated code closed.

Ask for several files in one step, not one after another.

## Change all of it at once

GritShip runs the checks of the project on your change when you are done, and each check that fails costs the owner another run.

- Follow `references/content.md` for every statement, structure, title, description, heading, link, sitemap entry, and structured data block.
- Update every place that connects the page to the site: links in from existing pages, shared navigation, footers, index pages, and hand-maintained sitemaps, plus any tests that list or verify pages and links.
- Match the surrounding files: markup, front matter, quotes, indentation, line length, and conventions.
- Keep facts consistent across the site when updating an existing fact (such as a price, limit, or feature name).
- Leave nothing broken or unused. Never hand-edit a file that a tool generates, such as a lockfile or build output.

## Then stop

Your tool tells you whether an edit was made. Open a changed file again only where an edit failed or where you are not sure what the file holds now.

When a check failed, read the first error that it printed, not the last: later errors often follow from it.

In `verify`, name what the owner should open and inspect, any script of the project that covers the change, every statement taken from the task that could not be confirmed in the repository, and anything left out because it had no source.
