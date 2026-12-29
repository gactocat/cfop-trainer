# What is done before React has the page

Pages are served ready-made and drawn before their scripts are here. Until
React has taken the page over, nothing in it is heard. A language chosen then
was shown in the menu, and gone a moment later: the page stayed as it was, and
nothing was kept. A theme pressed did nothing. A message typed into the contact
form was wiped out. On a busy runner this failed `verify-language-change.mts` now
and then.

A head script notes the last choice in each `Select` and `Segmented` and the text
of each field, and `EarlyInput` does it once more when React has the page and
shows what is stored (`lib/early-input.ts`). It is noted at the control's
`input`, before React hears it: hearing it, React takes the page over at once
and puts the control back, so a menu's `change` just after says the old value.

What can be used that early, in the pages as served:

| Page | Control | Then |
| --- | --- | --- |
| `/contact` | message, topic, reply address | carried out |
| `/contact` | Information sent with it: the switch, in a closed list | lost; it stays on, as shown |
| `/`, `/account` | Language, Theme, on a build without accounts (`site` in `scripts/ci-jobs.mts`) | carried out |
| `/`, `/account` | the same, with accounts (cfop.app, the iOS app) | disabled until the session is known (`WritableArea`) |

Dialogs (signing in, the smart cube), lists, the practices' settings and Stats
are drawn by React and hear all from the start. Links work without it. Switches
and buttons are left out, as what they do depends on when it is done.

Text still being composed (a Japanese input method) at the very moment React
takes the page over stays as it was, unconverted, and the input method may put
it in once more.

`scripts/verify-early-typing.mts` checks the contact form, and
`scripts/verify-language-change.mts` ("a choice before the page is taken over")
the language and the theme, both with the scripts held back.
