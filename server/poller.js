import cron from 'node-cron';
import { insertSnapshot, purgeOldData } from './database.js';

let pollingInterval = null;
let pollingCronTask = null;
let purgeCronTask = null;
let luciClient = null;
let latestSnapshot = null;

function clearActiveSchedule() {
  if (pollingInterval) {
    clearInterval(pollingInterval);
    pollingInterval = null;
  }
  if (pollingCronTask) {
    pollingCronTask.stop();
    pollingCronTask = null;
  }
}

function scheduleAt(intervalSeconds) {
  clearActiveSchedule();
  if (intervalSeconds < 60) {
    pollingInterval = setInterval(poll, intervalSeconds * 1000);
  } else {
    const minutes = Math.max(1, Math.floor(intervalSeconds / 60));
    pollingCronTask = cron.schedule(`*/${minutes} * * * *`, poll);
  }
}

/**
 * Start the polling service that periodically collects data from the router.
 */
export function startPolling(client, intervalSeconds = 10) {
  luciClient = client;

  poll();
  scheduleAt(intervalSeconds);

  if (!purgeCronTask) {
    purgeCronTask = cron.schedule('0 3 * * *', () => {
      purgeOldData(30);
      console.log('[Poller] Daily data purge completed');
    });
  }

  console.log(`[Poller] Started — polling every ${intervalSeconds}s`);
}

/**
 * Perform a single poll cycle.
 */
async function poll() {
  try {
    const data = await luciClient.collectAll();
    if (data) {
      insertSnapshot(data);
      latestSnapshot = data;
    }
  } catch (err) {
    console.error('[Poller] Poll cycle error:', err.message);
  }
}

/**
 * Get the latest in-memory snapshot (faster than DB query).
 */
export function getLatestSnapshot() {
  return latestSnapshot;
}

/**
 * Update the polling interval at runtime.
 */
export function setPollingInterval(seconds) {
  scheduleAt(seconds);
  console.log(`[Poller] Interval updated to ${seconds}s`);
}

/**
 * Stop polling.
 */
export function stopPolling() {
  clearActiveSchedule();
  if (purgeCronTask) {
    purgeCronTask.stop();
    purgeCronTask = null;
  }
  console.log('[Poller] Stopped');
}
