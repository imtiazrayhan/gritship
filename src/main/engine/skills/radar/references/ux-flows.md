# Faults that stop a visitor in a form or at the payment

Use this for a product with a sign-up, a payment or another form that a visitor has to get through. Take only the parts that the product has.

Each fault here can be seen in the code. In the evidence, say what the visitor does and what happens then: "A visitor sends the sign-up with a taken address. Line 31 throws, nothing catches it, and the page shows nothing." What needs a number or a taste to judge is no finding: how many fields a form has, their order, the words on a button, an empty screen, the look of the prices.

## Forms

- **What was typed is lost after an error.** The form is emptied in a `finally`, or the server sends the page again without the values. In React 19, a function given to `action` empties the fields that no state holds when it returns, also when it returns an error: the values have to come back through `defaultValue`.
- **A failure looks like a success, or like nothing.** `fetch` does not throw on a status such as 500. Look for a form that never asks for `ok` or the status, and for a button that stays off after an error because only the good path turns it on again.
- **A taken address.** The sign-up writes the user, the database refuses the second one, and the visitor gets a server error and not a sentence.
- **Pasting is blocked** in a field for a password or a code: a paste handler that only prevents. A code over several boxes that takes one digit of a pasted code is the same fault.
- **A field without a label.** No `<label>`, no aria-label and no aria-labelledby. A placeholder alone is none.
- **A dialog that cannot be closed:** no button for it, and no answer to Escape.
- **A link by mail that runs out,** and the page behind it offers no way to get a new one.

False alarms: a paste handler that cleans the text or spreads it over the boxes. A label that wraps its field, or that a shared field component adds: read the component. A `<dialog>` opened with `showModal`, or the dialog of a library, which closes on Escape by itself. A question that has to be answered.

## Payments that repeat

Find what the product does with the messages of its payment service, and what it asks before it gives access.

- **A failed renewal changes nothing.** The product handles the first payment and no message about a later one, such as `invoice.payment_failed`, `customer.subscription.updated` or `customer.subscription.deleted` at Stripe. So access stays without a payment, or ends and nobody says why.
- **No way to cancel.** No call that cancels, no link to the customer pages of the payment service, and no page that says how.
- **Cancelling does something else than the page says.** The page promises access to the end of the paid time, and the code ends it at once.

False alarms: access that is read from the payment service each time. A merchant of record that takes care of the cancelling itself. Mails about a failed payment that are switched on at the payment service: the code cannot show that, so never say that no mail is sent.

## How bad

- p1: nobody can finish the sign-up or the payment, or a customer is charged after the product said that it was cancelled.
- p2: the rest.
- How customers cancel, and what happens to access after a failed payment, is the owner's to decide: file those with auto false.
