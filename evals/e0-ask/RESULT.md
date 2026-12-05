# E0: does AskUserQuestion appear in an eval trace?

Date: 2026-12-04 (UTC)

Command, run once from the repo root:

    claude plugin eval . --case 'e0-ask' --runs 1 --ablation none --max-cost-usd 1 --trust-plugin --no-publish

Runner-reported cost: $0.05 (1 run, 1 turn, 3 s).

Runner output for the `tool_used` grader (tool `AskUserQuestion`, min 1):

    ✗ ask-tool-called (weight 1): AskUserQuestion called 0x (expected 1..∞)

The `regex` grader over the trace matched the bare word:

    ✓ ask-tool-in-trace (weight 1): matched AskUserQuestion

That match is not evidence of a call: the structured `tool_used` check counted zero calls. The trace was not kept (the run had no `--keep-temp`), so the matched line cannot be quoted; the prompt text, which names the tool, is the likely source of the match, not a confirmed one. The runner also printed `not granted (missing --allow-tools grant, or a malformed entry): Bash, Write, Edit`; the question tool itself was not listed as ungranted. The run ended after one turn with no tool call recorded.

Conclusion: no question case is ever written. In an eval run the question tool was never recorded as called, so a grader cannot rely on it appearing in the trace.
