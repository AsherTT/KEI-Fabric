import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { run } from '../../.agents/skills/codex-dsh-report-relay/scripts/relay.mjs';
import { config, entry, json } from '../../.agents/skills/codex-dsh-report-relay/scripts/store.mjs';
import { sync } from '../../.agents/skills/codex-dsh-report-relay/scripts/workflow.mjs';

const retryDelays = [1000, 3000];
const transientConnection = /^(?:DSH session is busy or unavailable|fetch failed|The operation was aborted due to timeout|DSH local login rejected \(5\d\d\)|session\/list returned HTTP 5\d\d)$/;

export async function dispatchWithRetry(deliver, wait = delay) {
  let result = await deliver();
  let checks = 1;
  for (const pause of retryDelays) {
    // The relay reports this status only before it reserves a native send.
    if (result.status !== 'waiting-to-dispatch' || !transientConnection.test(result.reason)) break;
    await wait(pause);
    result = await deliver();
    checks++;
  }
  return { ...result, deliveryChecks: checks };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.length !== 3) throw new Error('Supply the review stage');
    const [, , stage] = process.argv;
    const context = config();
    const login = readFileSync(0, 'utf8');
    const prepared = await sync(context, ['sync', stage]);
    let result = { ...prepared, deliveryChecks: 0 };
    if (prepared.status === 'ready-to-dispatch') {
      const { requestId } = prepared;
      result = await dispatchWithRetry(async () => {
        try {
          const response = await run(context, 'dispatch', requestId, login);
          return { status: 'dsh-admitted', requestId, target: response.target };
        } catch (error) {
          const reserved = json(entry(context, requestId, 'dsh-attempt.json'));
          return {
            status: reserved ? 'dsh-delivery-uncertain' : 'waiting-to-dispatch',
            requestId,
            reason: error.message,
          };
        }
      });
    }
    console.log(JSON.stringify(result));
  } catch (error) {
    console.error(error.message.split('\n')[0]);
    process.exitCode = 1;
  }
}
