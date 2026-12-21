# How Snowflake is built with an AI agent

Snowflake is written by an AI coding agent (Claude Code), steered by a person.

- The design and every number (sizes, timings, colours, tolerances) are written down before the code that uses them, and each number lives in one place in the code.
- The geometry core is pure TypeScript with unit tests, so the paper's shape can be checked without a browser.
- The agent looks at what it draws, in the browser preview and in screenshots at phone and desktop sizes.
- [`AGENTS.md`](../AGENTS.md) holds the rules every change follows, and [`CLAUDE.md`](../CLAUDE.md) the routine for a session. A project skill records how to run, check and preview the project.
- Decisions that shape the code are written down as [ADRs](adr/).
- The pre-commit hook runs `npm run check`, so a commit that fails the checks does not land.
- What only a person can judge, such as how cutting feels on a real phone, is done by the person, last.
