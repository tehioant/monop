# Expo client

Solo uses the engine locally. In online play, render the server's view and send actions through the client session. Change shared rules in the engine, not in the UI.

For invite handling, run from `packages/app`:

```sh
node --test --test-reporter=tap --test-name-pattern='^native invite intake' test/invite-link.test.ts
```

Expect one passing case for malformed links and cold or warm delivery. This checks the redirect logic, not OS link delivery or rendering. For native work, use the [simulator setup](../../README.md#3-run-solo-in-the-ios-simulator).