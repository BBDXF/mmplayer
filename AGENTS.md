# mmplayer agent rules

- One goal per task, at most 3 steps. Commit locally after every step that builds; do NOT push.
- Test against local builds first (local drawgui via MMPLAYER_DRAWGUI_LOCAL=/tmp/opencode/dgprefix). Pushing, pinning a release and CI happen once at the end, by the orchestrator.
- Verify with: `npx tsc --noEmit -p app`, `ninja -C <build>`, and a 5 s headless launch
  (`SDL_VIDEODRIVER=dummy MMPLAYER_AO=null timeout -s KILL 5 bin/mmplayer`) with no JS errors.
- There is no test suite. Do not add tests, benches or self-check scripts unless asked.
- Don't wait for GitHub CI inside a task; the orchestrator checks CI.
- Don't patch drawgui from here; note the gap and work around minimally.
- Commit with env `GIT_AUTHOR_*`/`GIT_COMMITTER_*` = `BBDXF <BBDXF@users.noreply.github.com>`; never `git config`.
