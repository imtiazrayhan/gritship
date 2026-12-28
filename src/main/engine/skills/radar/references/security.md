# Faults that let a stranger in

Use this for a product with accounts, payments, uploads, an API that others call, or a feature that asks an AI model. Take only the parts that the product has.

Trace a legitimate caller through the code. Check which account, role and record the product permits at each step. A signed-in member can still lack access to a different account. Cite the entry point, the decision and the effect using file and line numbers. Keep credentials and personal data out of the task.

Your request forbids a task that proposes a new package or service. So the cure in a task uses what the product has already: its own check, its own helper, a setting of a library that it uses.

## Sign-in and sessions

- **A door without the lock that its neighbours have.** Find how the product checks who is signed in: a middleware, a guard, a wrapper. List the handlers that change or show private data. Look for the one that lacks the check.
- **A record loaded by an id from the request alone.** The handler takes an id and loads the record, and nothing ties the record to the signed-in user. Search for the calls that load by id, and read each.
- **Shared state.** Check whether a cache, batch read or export preserves the same account and permission filters as a single read. Follow a cache hit as well as a miss. A cache confined to one request may already have the right scope.
- **A field that the user should not set.** The body of a request is spread into an update, so a stranger can send a role, a price or an owner.
- **Passwords.** Stored as they are, or with a fast hash such as md5 or sha1. Compared with ==.
- **A reset or invitation token.** Made with a random function that is not for secrets, or from the time. Without an end, or usable twice.
- **The session.** A cookie without HttpOnly, Secure or SameSite. A signed token that is read without its signature being checked, or signed with a secret that is written in the code.

False alarms: a route that is meant to be public, such as a sign-up or a webhook. A check that one shared wrapper does for every route of a folder: read the wrapper before you call a route open.

## Input that becomes a query, a command, a path or HTML

- **A query built from text.** Input is put into a query with + or inside a template. In a document database, an object from the body is used as the filter.
- **A command.** Input reaches exec, system, spawn with a shell, or eval.
- **A path.** Input is joined to a folder and nothing stops "..".
- **HTML.** Text of a user is written with innerHTML, dangerouslySetInnerHTML, v-html, or a "safe" or "raw" filter.
- **An address.** The server fetches an address that a user gave. A redirect goes to an address from the request.

False alarms: a query method that binds its values. A template that escapes by default. A value that looks like input and is a constant. Trace the value back to where it comes from before you file.

## Files from users

- No limit on the size.
- The kind is judged by the name of the file alone.
- The file is kept, under the name that the user gave, in a folder that the web server shows.
- An archive is unpacked and the paths in it are not checked.

## Payments and webhooks

- A webhook that does not check the signature of its sender.
- An amount, a price or a plan that is taken from what the browser sent.
- Access that is given on the page that the buyer returns to, and not when the payment service confirms.
- The same confirmation handled twice gives twice.

## Secrets and settings

- A key, a token or a password written in a file of code or of settings. Search the code for it.
- A tracked env file or key file. Use the name alone. Leave its contents closed and out of searches. Its presence can justify a review. The name alone cannot establish that a live secret was exposed.
- A secret in a variable that the build puts into the browser, such as one that begins with NEXT_PUBLIC_ or VITE_.
- Access from every origin together with cookies.
- An error that is sent to the browser with its stack, or a debug setting in what runs live.
- A log line that writes a body with a password or a token in it.

False alarms: an example file with made-up values, such as one whose name ends in .example. A key that is public by design, such as the publishable key of a payment service.

## An API that others call

- A route that writes and checks nobody.
- A list without an upper limit on how much one request can ask for.
- A limit on tries that the sign-in and the password reset lack. File this only when the product has such a limit somewhere, or a setting for one: otherwise it is a new service.

## Features that ask an AI model

- **The answer is used as if the product wrote it.** It reaches eval, a query, a command, a path, an address that the server fetches, or innerHTML. The model read text of users or of web pages, so a stranger can word what it answers.
- **The request to the model is the only lock.** It says "show only the orders of this user", and the function that the model calls takes any id. The function has to take the user from the session and not from the model.
- **Data of someone else in the request.** A search over documents, or a kept conversation, that no line ties to the signed-in user or the account.
- **It acts on the words of a stranger.** The model reads a mail, a page or an upload, and can send, delete or pay without a yes of the user.
- **No end.** A route that asks the model without a sign-in, or with no limit on the length of the input, on the tokens of the answer or on the rounds of a loop. A stranger spends the owner's money with it.

False alarms: an answer that a template shows as text. A request to the model that a visitor could read: it is no secret, unless it holds one. A function that reads only what the signed-in user may read anyway.

## How bad

- p1: a stranger can read or change what belongs to another, run something, or cause a payment or an access that was not paid for. A live secret is in the repository.
- p2: the same, for someone who is signed in and should not be able to. A missing limit. A cookie or an error setting.
- Not a task: a way in that needs access that the attacker has anyway, or a fault in code that nothing reaches.
