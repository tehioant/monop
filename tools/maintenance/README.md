# README recipe maintenance (disabled)

From the root, run `node scripts/lint-recipe.mjs` for a local refresh and
`node --test --test-reporter=tap scripts/level5/recipe*.test.mjs` for offline fixtures.
The recognizer accepts the current final `lint` job shape and reads the actionlint
version and digest as data. Review changes to the step mappings alongside CI.
Never paste an unknown `run` body into the generator.

`lint-recipe.yml.disabled` is outside the workflows directory. Do not enable it
without separate maintainer approval for the schedule, repository writes and
recurring CI (both branch pushes and PRs can run the full suite). Start only
from an already aligned main. No backfill, artificial drift or manual dispatch.

Before activation, verify a dedicated machine account can trigger **check** and
**lint** under repository rules. Scope its fine-grained token to this repository
(contents and pull requests read/write, no workflow changes or rules bypass).
Never substitute `GITHUB_TOKEN`. Restrict the maintenance branch to the bot and
protect main. Set `RECIPE_BOT` to the approved login, secret `RECIPE_TOKEN` to
its credential, and `RECIPE_APPROVAL` to `schedule-write-and-ci` only after
approval. Activation requires a separate reviewed workflow change.

The job builds a README-only tree from the scheduled main SHA, not a local diff.
It never force pushes. If publication fails, inspect the branch and PR before
retrying. Only an exact, previously unsubmitted bot correction from current
main can resume without a new branch. Otherwise stop for inspection. Arrange deletion of the bot branch
after merge. If checks do not start, disable the approval variable and report
the blocker; do not bypass CI. Record the first natural run link (also in the
commit), PR, exact-head check and lint results and human review on #74. No
auto-merge. Local mocks are not hosted evidence.
