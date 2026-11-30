# ontario-employment-standards

Ontario *Employment Standards Act, 2000* pay rules as tested code: minimum wage, overtime (week by week, with O. Reg. 285/01 industry thresholds and exemptions), public holiday pay, vacation pay, wage statement contents, deductions, CPP/EI. Each rule carries its section, a quote, its source and the date it was verified; integer-cent arithmetic; refuses rather than guesses.

```ts
import { checkPaystub, ontarioRules, receiptText } from "ontario-employment-standards";
const result = checkPaystub(stub, ontarioRules);
```
Information, not legal advice. (Not yet published to npm.)
