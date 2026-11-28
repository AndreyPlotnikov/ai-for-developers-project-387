# implement-spec in GitHub Actions

For an implement-spec request in this workflow, identify the spec issue number N and use one integration branch:

1. Run `node scripts/implement-spec-checkpoint.mjs start N`. This fetches the existing branch or creates it from the default branch. If it fails, stop and report the error. Inspect its commits and the spec's tickets to determine the remaining work. Do not repeat completed tickets.
2. Merge each completed ticket into the integration branch. Immediately run `node scripts/implement-spec-checkpoint.mjs checkpoint N` before starting further dependent work. It pushes the branch and creates or reuses a draft PR. Stop if the checkpoint fails; rerun it to repair a pushed branch whose PR creation failed.
3. Continue on that same branch and PR. Before finishing, checkpoint review fixes as well. Do not create other remote branches or PRs. Keep the integration branch checked out when returning to OpenCode.

Only committed ticket work is published. Review the changes before committing; never commit credentials, generated dependencies, or node_modules. A checkpoint is complete only after the script confirms the PR.

On an agent timeout, Actions attempts to upload a one-day artifact containing scanned patches for tracked, uncommitted changes in workspace worktrees. New files and commits on unpublished branches are not included. Check each accompanying HEAD and inspect the patches for secrets. Apply the staged patch with `git apply --index` first, then apply the unstaged patch with `git apply`. An unresolved merge, failed scan, inaccessible worktree, runner cancellation, or job timeout can prevent the artifact from being produced; checkpoints remain the primary recovery mechanism.
