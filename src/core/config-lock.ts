/**
 * The credential store's writer lock (Layer 0): an `O_EXCL` sibling file at
 * `<store>.lock` holding its owner's pid, host and a nonce, judged stale by the
 * owner's liveness where it can be asked and by age where it cannot
 * (CC-CFG-55/56/58/62). {@link withStoreLock} is the one entry point.
 *
 * Moved unchanged from `core/config-write.ts` on 2026-10-27.
 */
import { type FileHandle, lstat, open, readFile, rm, stat } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { hostname } from 'node:os';
import { randomBytes } from 'node:crypto';

import { storeFailure } from './atomic-write.js';
import { InstagramError } from './types.js';

/** How long a writer waits for another writer's lock before giving up. */
export const LOCK_TIMEOUT_MS = 10_000;
/**
 * A lock older than this is taken to belong to a writer that crashed — but only
 * when its owner cannot be checked directly (see {@link lockIsStale}).
 */
const LOCK_STALE_MS = 30_000;
/** Pause between attempts to take a held lock. */
const LOCK_RETRY_MS = 20;
/** How long a refused create is retried on Windows (see {@link createLock}). */
const DELETE_PENDING_GRACE_MS = 1_000;
/**
 * What this process writes into a lock it takes: its pid and host, so a waiter
 * can ask whether the owner is still running instead of guessing from the age,
 * then a nonce that makes each lock's record its own (CC-CFG-62): a writer
 * removes a lock only while the record there is still the one it took, or the
 * one it judged stale — never a lock another writer has taken since.
 */
function newLockRecord(): string {
  return `${process.pid}@${hostname()}@${randomBytes(16).toString('hex')}\n`;
}
/**
 * The locks this process holds right now, each with the record it wrote. A
 * record naming this very process is alive only while it is the one held here:
 * one it failed to release (CC-CFG-56), or one left by a crashed predecessor
 * that ran under the same pid (a container's pid 1 after a restart), would
 * otherwise look held until this process exits.
 */
const heldLocks = new Map<string, string>();

/**
 * The record at `lockPath`, or `''` when there is none to read: gone, a
 * directory or a dangling link at the name. Every judgement and every removal
 * reads through here, so "unreadable" compares equal to itself (CC-CFG-55's
 * directory is still judged, and still fails its removal loudly).
 */
async function readLockRecord(lockPath: string): Promise<string> {
  return readFile(lockPath, 'utf8').catch(() => '');
}

/** What a waiter saw at the lock's name: the record, and which file held it. */
interface LockSnapshot {
  record: string;
  /**
   * Device, inode and change time of the entry itself (`lstat`, so a link is
   * not followed). The record alone cannot tell two locks apart while either
   * is empty or unreadable (CC-CFG-90).
   */
  identity: string;
}

/**
 * The lock at `lockPath` as it is now, or `undefined` when nothing is at the
 * name: released since the failed create. `lstat` failing for any other reason
 * is treated the same way, as nothing this waiter can judge; the create that
 * just failed with `EEXIST` had the same access to the directory, so in
 * practice only `ENOENT` reaches here.
 */
async function readLock(lockPath: string): Promise<LockSnapshot | undefined> {
  let entry;
  try {
    entry = await lstat(lockPath, { bigint: true });
  } catch {
    return undefined;
  }
  return {
    record: await readLockRecord(lockPath),
    identity: `${entry.dev}:${entry.ino}:${entry.ctimeNs}`,
  };
}

/**
 * Clear a lock judged stale, only if it is still the very one judged: same
 * record AND same file (CC-CFG-62, CC-CFG-90). POSIX has no compare-and-unlink,
 * so a lock replaced between this read and the unlink is still removed — a
 * window of one syscall, where the unconditional `rm` this replaced was open
 * for as long as the lock existed. Errors from the unlink propagate; the caller
 * decides whether they matter.
 */
async function clearStaleLock(lockPath: string, judged: LockSnapshot): Promise<void> {
  const now = await readLock(lockPath);
  if (now?.record !== judged.record || now.identity !== judged.identity) return;
  await rm(lockPath, { force: true });
}

/**
 * Stop counting `record` as held. Another writer in this process may already
 * hold a new lock at the same path, and that entry stays (CC-CFG-95).
 */
function forgetLock(lockPath: string, record: string): void {
  if (heldLocks.get(lockPath) === record) heldLocks.delete(lockPath);
}

/**
 * Give back a lock this process took. It is forgotten whether or not the
 * removal works (CC-CFG-58), but only once that has been tried: forgotten
 * first, a waiter in this process judged it dead and cleared it too, and the
 * later of the two removals could take the next writer's lock (CC-CFG-95).
 * The removal is best-effort (CC-CFG-56) and happens only while the lock is
 * still ours: a lock cleared under this writer and taken by another is that
 * writer's to release (CC-CFG-62). That includes a lock with no record yet,
 * which is another writer caught between its create and its write; whatever
 * else sits at the name (a directory, a dangling link) is left for the next
 * writer to judge, as a lock whose release failed always was.
 */
async function releaseLock(lockPath: string, record: string): Promise<void> {
  // The nonce makes this record unique to this lock, so the record alone
  // identifies it; an empty lock, the case CC-CFG-90 adds the file identity
  // for, is never ours.
  if ((await readLockRecord(lockPath)) === record) {
    await rm(lockPath, { force: true }).catch(() => undefined);
  }
  forgetLock(lockPath, record);
}

/**
 * Age of the lock at `lockPath` in milliseconds. A lock that cannot be stat'ed —
 * a dangling link that nothing will ever remove, or a lock released since it
 * was read — is reported as infinitely old, so the caller clears it and tries
 * again at once. The clear removes only the file that was read (CC-CFG-90), so
 * a lock another writer has taken since is left alone.
 */
async function lockAge(lockPath: string): Promise<number> {
  try {
    return Date.now() - (await stat(lockPath)).mtimeMs;
  } catch {
    return Number.POSITIVE_INFINITY;
  }
}

/** A lock record: `pid@host`, optionally followed by `@` and a 128-bit hex nonce. */
const LOCK_RECORD = /^([1-9]\d{0,8})@(.+?)(?:@[0-9a-f]{32})?\n$/;

/**
 * Whether the process named in a lock record is still running, or `undefined`
 * when the record cannot answer that: empty (a lock from a writer that predates
 * the record, or one caught between its create and its write), unreadable (a
 * directory or a dangling link at the name), malformed, or naming another host,
 * whose pids mean nothing here. Pid 0 and negative pids are never parsed: to
 * `kill` they address a process GROUP, not the owner.
 *
 * Signal 0 checks existence without delivering anything. Only `ESRCH` means the
 * owner is gone; `EPERM` is a live process owned by another user, and any other
 * failure is taken as alive too, so a doubt leaves the lock in place.
 *
 * Both record shapes parse: `pid@host` from a build before CC-CFG-62 and
 * `pid@host@nonce` from this one. The nonce is matched as exactly 32 hex digits
 * so a host name is never cut short at an `@` of its own.
 */
function lockOwnerAlive(lockPath: string, record: string): boolean | undefined {
  const owner = LOCK_RECORD.exec(record);
  if (owner?.[2] !== hostname()) return undefined;
  const pid = Number(owner[1]);
  if (pid === process.pid) return heldLocks.get(lockPath) === record;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code !== 'ESRCH';
  }
}

/**
 * Whether a held lock belongs to a writer that can no longer release it.
 *
 * Corner case (CC-CFG-58): the age alone used to decide, so a LIVE writer
 * slower than {@link LOCK_STALE_MS} — a hung `fsync` on a network home, a
 * debugger pause, a laptop lid closed mid-login — had its lock cleared under it.
 * The next writer then read the store before the slow one renamed its copy in,
 * and whichever renamed last discarded the other profile's fresh token. A lock
 * whose owner is recorded on this host is now judged by asking the kernel
 * whether that pid still runs, and its age is ignored. A heartbeat (re-touching
 * the lock) was rejected: it stalls in exactly the pauses above, so it would
 * only move the threshold.
 *
 * The age is still the fallback wherever the owner cannot be asked (see
 * {@link lockOwnerAlive}), which keeps crash recovery for a lock written by an
 * older build and for a store shared across machines. Residuals, accepted: a
 * crashed owner's pid reused by an unrelated process keeps the lock "alive", so
 * the next writer times out with a message telling the operator to delete the
 * lock — a wait, never a lost token; two hosts that share a hostname AND a home
 * directory can judge each other's live writer dead; a writer on another host
 * slower than {@link LOCK_STALE_MS} is still cleared by age, as before.
 */
async function lockIsStale(lockPath: string, record: string): Promise<boolean> {
  const alive = lockOwnerAlive(lockPath, record);
  if (alive !== undefined) return !alive;
  return (await lockAge(lockPath)) > LOCK_STALE_MS;
}

/**
 * Create the lock file exclusively, or reject with the raw `node:fs` error.
 *
 * Corner case (CC-CFG-94): on Windows a file being deleted keeps its name until
 * its last handle closes, and a create at that name is refused as access denied
 * (`EPERM` from libuv), not `EEXIST`. A writer that tried while another was
 * releasing the lock therefore failed at once instead of waiting its turn. The
 * code is the same one a directory closed to this user gives, so the refusal is
 * retried for a short grace only, and is reported if it lasts. Elsewhere an
 * unlinked name is free at once and a refusal is final.
 */
async function createLock(lockPath: string, platform: NodeJS.Platform): Promise<FileHandle> {
  const giveUp = Date.now() + DELETE_PENDING_GRACE_MS;
  for (;;) {
    try {
      return await open(lockPath, 'wx', 0o600);
    } catch (err) {
      const code = String((err as NodeJS.ErrnoException).code);
      const maybePending = platform === 'win32' && ['EPERM', 'EACCES'].includes(code);
      if (!maybePending || Date.now() >= giveUp) throw err;
    }
    await sleep(LOCK_RETRY_MS);
  }
}

/**
 * Take the lock: create it exclusively and record this process as its owner.
 * Returns the record written, or `undefined` when another writer holds the lock.
 */
async function acquireLock(
  lockPath: string,
  filePath: string,
  platform: NodeJS.Platform,
): Promise<string | undefined> {
  let handle;
  try {
    handle = await createLock(lockPath, platform);
  } catch (err) {
    // `EEXIST` is the one failure waiting can cure: another writer holds the
    // lock. Anything else (`ENAMETOOLONG`, `EACCES` on a directory an ACL has
    // closed) will not clear by waiting, so it fails like any other step.
    if ((err as NodeJS.ErrnoException).code !== 'EEXIST') {
      throw storeFailure(err, 'write', filePath);
    }
    return undefined;
  }
  // Held before the record can be read (CC-CFG-95): a waiter in this process
  // that reads a record of its own pid not listed here judges the lock dead.
  const record = newLockRecord();
  heldLocks.set(lockPath, record);
  try {
    await handle.writeFile(record);
  } catch (err) {
    // A lock without its record would be judged by age alone; rather than hold
    // one, give it back (best-effort) and fail like any other write step.
    await handle.close().catch(() => undefined);
    await rm(lockPath, { force: true }).catch(() => undefined);
    forgetLock(lockPath, record);
    throw storeFailure(err, 'write', filePath);
  }
  await handle.close();
  return record;
}

/**
 * Run `critical` while holding an exclusive lock on the store.
 *
 * `writeCredentials` is a read-modify-write of ONE file shared by every profile.
 * The rename makes each write atomic, but not the sequence: two writers — a
 * `login` for one profile and a `refresh` for another, two server windows
 * refreshing at once (CC-AUTH-14), or two calls in one process — each read the
 * same old text, each merge in their own keys, and the second rename discards
 * the first writer's credentials without a word. The lock is a sibling file
 * created with `O_EXCL` (`wx`), which is atomic on every local filesystem, at
 * 0600 like everything else in the directory, holding its owner's pid and host.
 * A holder that crashed leaves it behind, so one {@link lockIsStale} judges
 * abandoned is cleared; otherwise a writer that waits past `timeoutMs` stops
 * with an error naming the lock file, rather than writing without it.
 *
 * Corner case (CC-CFG-62): every removal used to be an unconditional `rm` of
 * the NAME. Two waiters that judged the same stale lock could both clear it, the
 * later `rm` taking the earlier one's fresh lock with it; and a writer whose own
 * lock had been cleared under it (judged by age from another host, or by that
 * race) released by `rm` too, deleting whichever writer's lock sat there by then
 * and letting a third writer in beside it. Each lock now carries a nonce, and a
 * lock is removed only while its record is still the one judged stale, or the
 * one this writer took. Residual, accepted: POSIX has no compare-and-unlink, so
 * a lock replaced between that read and the unlink is still removed — one
 * syscall wide, and only after a writer has crashed or been judged so. A build
 * from before the nonce parses no owner from a new record and judges it by age
 * alone, as it judges a lock from another host.
 *
 * `platform` is a parameter so the Windows wait can be tested on POSIX.
 */
export async function withStoreLock(
  filePath: string,
  timeoutMs: number,
  critical: () => Promise<void>,
  platform: NodeJS.Platform = process.platform,
): Promise<void> {
  const lockPath = `${filePath}.lock`;
  const deadline = Date.now() + timeoutMs;
  let held: string | undefined;
  while ((held = await acquireLock(lockPath, filePath, platform)) === undefined) {
    if (Date.now() >= deadline) {
      throw new InstagramError(
        `Cannot write the credential store at ${filePath}: its lock ${lockPath} is held by ` +
          `another writer and was not released within ${timeoutMs} ms; retry once any ` +
          'other login or refresh has finished, or delete the lock file if none is running',
        { kind: 'validation' },
      );
    }
    // Corner case (CC-CFG-90): a lock released between the failed create and
    // this read used to be read as an empty record and, having no age, judged
    // stale. The clear then re-read an empty record — from a lock another
    // writer had created in between and not yet written its record into — and
    // removed it, letting this writer in beside that one: two read-modify-writes
    // at once, and one profile's new token lost. A lock that is gone is not
    // judged at all, and a clear removes only the file it judged.
    const seen = await readLock(lockPath);
    if (seen !== undefined && (await lockIsStale(lockPath, seen.record))) {
      // A stale lock that cannot be cleared (a directory now sits at the name, or
      // the store directory refuses the unlink) will not clear by waiting either,
      // and its raw `node:fs` error must not escape unwrapped (CC-CFG-55).
      try {
        await clearStaleLock(lockPath, seen);
      } catch (err) {
        throw storeFailure(err, 'write', filePath);
      }
    }
    await sleep(LOCK_RETRY_MS);
  }
  try {
    await critical();
  } catch (err) {
    // Released best-effort on this path: whatever made the write fail (a
    // directory that turned unwritable, say) can make the release fail too, and
    // its raw error must not replace the one that says why the write failed.
    await releaseLock(lockPath, held);
    throw err;
  }
  // Best-effort on the success path too (CC-CFG-56). The store has already been
  // replaced, so a failed release must not report a completed save as a failure
  // — the caller would retry a `login` whose token is already on disk. A lock left
  // behind costs at most one wait: the next writer clears it once its owner has
  // exited, or fails naming it if even that is impossible.
  await releaseLock(lockPath, held);
}
