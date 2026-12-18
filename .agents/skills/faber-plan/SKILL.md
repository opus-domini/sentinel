---
name: faber-plan
description: Plans approved requirements as incremental, verifiable milestones in specs/{YYYY-MM}/{DD}-{slug}/plan.md. Use for standard and architectural changes after scope approval.
---

# Faber Plan

Turn `requirements.md` (and current repository context) into a complete, traceable, directly executable implementation plan without reopening foundational decisions.

This skill **plans only**. It does not implement code or create commits during the same invocation.

## Ground rules

When invoking this skill:

- read the project instructions and `specs/README.md`;
- write in the language of the record: a new draft names it in its header line;
- recover the human scope decision from the conversation, PR or an existing record. Check it covers the actual revision of the requirements or the identified working diff. An issue alone may justify a fast fix. If scope is missing or materially different, pause the affected planning and identify the decision needed. Reuse valid authorization without asking again;
- inspect interfaces, callers, import rules, tests, project automation and documentation before naming files or commands;
- lock architectural decisions wherever evidence supports it, and flag when the change requires a new ADR in the project's decision catalog;
- convert current limitations into explicit enabling prerequisites rather than quietly shrinking the target state;
- write only the file `faber plan new` creates, as plain text and Mermaid;
- for an `architectural` change or any hard-to-reverse decision, optionally invoke `faber-challenge` before locking section 2 and copy its decision summary there;
- when seeing a layout, flow or architecture would help the design approval, optionally invoke `faber-preview` and write accepted changes back into `plan.md` before asking for approval;
- do not implement code, edit `docs/`, or create commits or branches during this invocation.

## Default execution policy

Use the project's instructions and actual test runner. Look for documented validation commands in the project instructions, contributor guidance and CI. Verify they exist before copying them into a plan. Record gaps. Permission to implement does not grant permission to commit, publish or deploy.

For each acceptance criterion identify the phase that can prove it. Read every scenario, example row and shared constraint. Cover them in the validations linked to that AC ID. A table row has no separate ID. Distinguish local checks, remote CI, publication, installation and observation when applicable. For a time window, name the start event, workload, success threshold and observation period. Keep those checks open until the evidence exists.

Unless the project says otherwise:

- work on a dedicated branch from the default branch, named by the project's convention (for example `feat/<slug>`);
- keep one coherent diff per milestone, and create a local commit only with explicit user authorization;
- identify the fast checks for a milestone and where to record their evidence;
- identify the integrated checks for the final closeout;
- never push or open a PR without explicit user authorization;
- make every focused test report a matching pass. Identify how the native runner distinguishes missing, skipped and passing cases;
- require observable assertions, negative controls and boundary cases. Include property tests or fuzzing where the project supports them.

## Design a plan that another session can execute

Find prior plans with `faber plan list`. Run `faber status <id>`, then read the requirements completely with `faber requirements show <id>`, and the research with `faber research show <id>` when the spec has one. Use `faber plan new <id>` once. If a plan exists, read `faber plan show <id>`. Preserve earlier decisions and verification history.

Complete the generated sections. State target state, boundaries, alternatives, prerequisites, affected paths, documentation decisions, branch and validation order. Use an optional challenge for an expensive or contested decision.

- Split the initial milestone into coherent increments. Link a source behind a design choice as `[REF-01](research.md)`. Keep stable two-digit or longer IDs under each `### M01: Title`. Keep the milestone ID in the three level-four headings, such as `#### M01 Tasks`. Use the generated order with blank lines around them. Group TASK items under Tasks, VAL under Validations and CLOSE under Closure criteria. Write a short, self-contained action on the first line, such as `- M01.TASK01: Implement the cutoff.` Indent details, commands and failure cases below that bullet. Only the first line and the criterion IDs appear in the execution checklist.
- VAL items link to declared criteria, for example `M01.VAL01 (AC-01, AC-02)`. Give each an exact native command, the expected behavior and a failure case. Verify that the test runner will run at least one relevant test.
- State the conditions for closure, including reviewed scope, any documentation deferral, fast checks and evidence. Group final checks by the phase that can prove them, under headings such as `### Local` and `### CI`. Give them stable IDs such as `- FINAL01: Check both callers.` Leave all checkboxes, results and reopening history to `execution.md`.

## Ask for design approval

Run `faber plan check <id>` and inspect every criterion-to-check mapping for actual coverage. Report the path, decisions, sequence, risks and deferred conditions. Recover authorization for this design revision or ask the owner before implementation.
