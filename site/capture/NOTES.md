# Product evidence for the landing page

Captured on 23 December 2026 from Shukatsu 0.1.1 in this checkout. Every person, company and posting is invented. The rules engine, the database, the web app and the gate are the real ones.

## Run it again

```sh
pnpm install
pnpm --filter e2e exec playwright install chromium   # once
node site/capture/capture.mjs                        # about 1 minute
node site/capture/capture.mjs --feeds                # also calls find_jobs, which fetches public job feeds
```

The script writes `gate.json` and `screens/`, prints the network result, and deletes its scratch folder. It sets `SHUKATSU_HOME` to a new folder under `$TMPDIR` and never touches `~/Shukatsu`. It drives only Playwright's bundled Chromium. The invented data is in `data.mjs`. Dates follow the day you run it, and ids change on every run.

## What is staged

- History: `shukatsu mcp` writes the past three weeks while a preload moves the `Date` it reads. The server's code is not changed. The gate calls in `gate.json` run on a server with no preload and the real clock.
- Confirmations: no job site was opened and nothing was sent. The script itself reports "Your application was sent" to `confirm_application`, as an AI would after reading a real page.
- Links use the real sites' URL shapes so that the built-in job-id rules read them. The ids are invented. Do not make them clickable on the site.
- Company names: each `.com` had no name server on 23 December 2026. That lowers the chance of a real company with the name and does not rule one out.
- Screens: the script turns off `scrollbar-gutter`, because headless Chromium hides the scrollbar and leaves an empty strip. Nothing else on the page is changed. `reducedMotion` is on.

## gate.json

`output` is what the server returned for `input`. Biome sets only the whitespace. The script stops if a verdict differs from the one expected; it never edits one. `rulesInForce` holds the rules every case ran against.

The two `claimed` outputs hold `resume.path`. The script writes the scratch folder in it as `/scratch`, and changes nothing else.

## Network check

Result: neither process connected to anything outside 127.0.0.1 while idle for 20 seconds, while the app's page was open for 5 seconds, or through a claim and the 5 seconds after it. The app's pages made no request to any host but their own, across every screen, size and theme.

`find_jobs` does connect out. With the profile seeded here it reached himalayas.app, jobicy.com and remoteok.com. Company boards on Greenhouse, Lever and Ashby are fetched too once the user watches one; that was read in the code, not run.

Method, on macOS:

1. Start `shukatsu open` and `shukatsu mcp` on the seeded folder.
2. Poll `lsof -nP -a -p <pid> -i -Fn` for each process, with 50 ms between looks (about 200 looks in 20 seconds), and keep every address that is not loopback.
3. In the same processes, subscribe to Node's `net.client.socket` diagnostics channel and log each host looked up and each address connected to. This catches a connection too short for lsof to see.
4. Record every request URL of every captured page through Playwright and compare its host with the app's.
5. Run `find_jobs` with `--feeds` as the control. Both methods saw its three connections, so an empty result means no connection rather than a blind check.

Limits: this covers Shukatsu's two processes only. The user's AI client sends what it reads to its own provider, and that was not measured. Child processes were not watched; a claim starts none, but `make_cv` and `make_letter` start Chrome. The other tools were not checked.
